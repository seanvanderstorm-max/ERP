import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {withScope} from '../src/db/scope.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {addDispatchJob} from './helpers/service-dispatch-fixture.js';

test('a roof section has one immutable property and branch identity, with scoped access across jobs and retry-safe registration',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects();
    const base=(jobId:string)=>'/v1/jobs/'+jobId+'/roof-sections';
    const get=(path:string,actor='reader')=>f.app.inject({url:path,headers:{authorization:actor}});
    const post=(path:string,payload:object,key:string=randomUUID(),actor='writer')=>f.app.inject({
      method:'POST',url:path,payload,headers:{authorization:actor,'idempotency-key':key}
    });
    const create=async(kind:string,payload:object,actor='writer')=>{
      const r=await post('/v1/operating-records/'+kind,payload,randomUUID(),actor);assert.equal(r.statusCode,201,r.body);return r.json().record;
    };
    const otherJob=await create('jobs',{branchId:f.job.branchId,customerId:f.job.customerId,propertyId:f.job.propertyId,number:'SAME-SITE',name:'Second roof call'});
    const off=await create('jobs',{branchId:f.offsite.branchIds[0],customerId:f.customer.id,propertyId:f.property.id,number:'OTHER-BRANCH',name:'Other branch visit'},'offsite');
    const otherSite=await addDispatchJob(f,'OTHER-SITE'),otherCompany=await addDispatchJob(f,'OUTSIDE','otherCompany');
    const path=base(f.job.id),values={name:'North wing',location:'East entry',roofSystem:'TPO membrane',description:'Office roof'};
    const opening={jobRevision:f.job.revision,values},key=randomUUID();
    assert.deepEqual((await get(path)).json().items,[]);
    assert.equal((await get(path+'/forms/register')).json().form.kind,'register');
    assert.equal((await get(path+'/forms/missing')).statusCode,404);
    assert.equal((await post(path,opening,key,'reader')).statusCode,403);
    assert.equal((await post(path,{...opening,jobRevision:f.job.revision+1})).statusCode,409);
    assert.equal((await post(path,{...opening,values:{...values,name:' '}})).statusCode,400);
    const attempts=await Promise.all([post(path,opening,key),post(path,opening,key)]);
    assert.deepEqual(attempts.map(r=>r.statusCode).sort(),[200,201],attempts.map(r=>r.body).join('\n'));
    const result=attempts.find(r=>r.statusCode===201)!.json(),{section,event}=result;
    const {sha256,...snapshot}=event;
    assert.equal(proposalHash(snapshot),sha256);assert.equal(section.latestSha256,sha256);
    assert.equal(section.intake.id,section.current.id);
    assert.deepEqual([section.number,section.propertyId,section.customerId,section.branchId,section.originJobId,section.name,section.roofSystem],
      [1,f.property.id,f.customer.id,f.job.branchId,f.job.id,values.name,values.roofSystem]);
    assert.deepEqual((await get(base(otherJob.id)+'/'+section.id)).json().section,section);
    assert.deepEqual((await get(base(otherJob.id)+'/'+section.id+'/history')).json(),{items:[event],nextBeforeRevision:null});
    assert.equal((await get(path+'/'+section.id)).json().forms.some((x:{kind:string})=>x.kind==='register'),false);
    assert.equal((await post(path,{...opening,values:{...values,name:'South'}},key)).statusCode,409);
    assert.equal((await post(base(otherJob.id),{jobRevision:1,values:{...values,name:' north WING '}})).statusCode,409);
    const second=await post(base(otherJob.id),{jobRevision:1,values:{...values,name:'South'}});assert.equal(second.statusCode,201,second.body);
    const page=(await get(path+'?limit=1')).json();assert.equal(page.items[0].id,second.json().section.id);assert.equal(page.nextBeforeNumber,2);
    const older=(await get(path+'?limit=1&beforeNumber=2')).json();assert.deepEqual(older.items,[section]);assert.equal(older.nextBeforeNumber,null);
    for(const [job,actor] of [[off,'offsite'],[otherSite,'reader'],[otherCompany,'otherCompany']] as const){
      assert.deepEqual((await get(base(job.id),actor)).json().items,[]);
      assert.equal((await get(base(job.id)+'/'+section.id,actor)).statusCode,404);
    }
    const alt=await create('properties',{customerId:f.customer.id,addressLine1:'12 Other St',city:'Austin',stateCode:'TX',postalCode:'78701'});
    const identity='/v1/operating-records/jobs/'+f.job.id;
    const checked=await f.app.inject({method:'POST',url:identity+'/identity-check',headers:{authorization:'writer','if-match':'1'},
      payload:{branchId:f.job.branchId,customerId:f.customer.id,propertyId:alt.id}});
    assert.equal(checked.statusCode,200,checked.body);assert.equal(checked.json().status,'retained_dependency');
    assert.equal((await f.app.inject({method:'PATCH',url:identity,headers:{authorization:'writer','if-match':'1'},payload:{propertyId:alt.id}})).statusCode,409);
    const grants=await f.db.pool.query(`SELECT has_table_privilege(current_user,'roof_ops.roof_section','UPDATE') AS root_update,
      has_table_privilege(current_user,'roof_ops.roof_section_event','DELETE') AS event_delete`);
    assert.deepEqual(grants.rows[0],{root_update:false,event_delete:false});
    assert.deepEqual((await withScope(f.db.pool,f.otherCompany,c=>c.query('SELECT id FROM roof_ops.roof_section_event'))).rows,[]);
    const archived=await f.app.inject({method:'PATCH',url:identity,headers:{authorization:'writer','if-match':'1'},payload:{state:'archived'}});
    assert.equal(archived.statusCode,200,archived.body);
    assert.equal((await post(path,opening,key)).statusCode,200);assert.equal((await post(path,{...opening,jobRevision:2})).statusCode,409);
    assert.equal((await get(base(otherJob.id)+'/'+section.id)).json().section.id,section.id);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await get(path)).statusCode,403);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
