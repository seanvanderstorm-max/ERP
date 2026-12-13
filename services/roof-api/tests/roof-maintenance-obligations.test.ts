import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {sectionPrerequisites,sectionCases,caseValues} from './helpers/roof-section-cases.js';

test('maintenance queue reconciles rebooked, resolved, renewed and retired section obligations and opens their precise source',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),route='/v1/roof-maintenance-obligations',asOf='2025-08-05';
    const req=(q:Record<string,string>={},actor='reader')=>f.app.inject({url:route+'?'+new URLSearchParams({asOf,...q}),headers:{authorization:actor}});
    const read=async(q:Record<string,string>={})=>{const res=await req(q);assert.equal(res.statusCode,200,res.body);return res.json();};
    const prepared=await sectionPrerequisites(f,'P7EA'),{api,refs}=prepared;let section=prepared.section;
    async function record(phase:string,overrides:Record<string,string|number>={}){
      const work=sectionCases[phase];assert.ok(work);
      const fields={...work.values,...overrides};
      const response=await api.post('/'+section.id+'/observations/'+work.kind,{
        expectedRevision:section.revision,expectedSha256:section.latestSha256,values:caseValues(fields,refs)});
      assert.equal(response.statusCode,201,response.body);
      const result=response.json();section=result.section;refs.set(phase,result.event.id);return result.event;
    }
    assert.deepEqual((await read()).items,[]);
    const visit=await record('P7EA'),rebook=await record('P7EB');
    let row=(await read({kind:'visit',due:'today'})).items[0];
    assert.deepEqual([row.sourceEventId,row.sourceSha256,row.obligationId,row.agreementVersionId,row.dueOn,row.originalDueOn,row.dueStatus,row.owner],
      [rebook.id,rebook.sha256,visit.id,refs.get('P7DW'),'2025-08-05','2025-08-01','today',visit.values.owner]);
    const previousVersion=row.agreementVersionId,renewal=await record('P7DY');
    const second=await record('P7EA',{version:renewal.id,dueOn:'2026-05-01',scope:'Next roof survey'});
    assert.deepEqual((await read()).items.map((r:{agreementVersionId:string})=>r.agreementVersionId),[previousVersion,renewal.id]);
    const firstPage=await read({limit:'1'});assert.ok(firstPage.nextCursor);
    assert.equal((await read({limit:'1',cursor:firstPage.nextCursor})).items[0].obligationId,second.id);
    assert.equal((await req({limit:'1',cursor:firstPage.nextCursor,due:'today'})).statusCode,400);
    assert.deepEqual((await req({},'offsite')).json().items,[]);assert.deepEqual((await req({},'otherCompany')).json().items,[]);
    const missed=await record('P7ED',{visit:visit.id,decidedOn:'2025-08-05'});
    const followup=await record('P7EE',{outcome:missed.id});
    await record('P7ED',{visit:second.id,decidedOn:'2026-05-01'});
    await record('P7DZ',{endedOn:'2026-05-01'});
    assert.deepEqual((await read({kind:'visit'})).items,[]);
    assert.deepEqual((await read({kind:'followup'})).items.map((r:{obligationId:string})=>r.obligationId),[followup.id]);
    await record('P7EF');assert.deepEqual((await read()).items,[]);
    const inspected=await record('P7DN'),drain=await record('P7EG',{inspection:inspected.id});
    const condition=await record('P7EH',{inspection:inspected.id});
    assert.deepEqual((await read({due:'overdue'})).items.map((r:{sourceEventId:string})=>r.sourceEventId),[drain.id]);
    assert.deepEqual((await read({due:'upcoming'})).items.map((r:{sourceEventId:string})=>r.sourceEventId),[condition.id]);
    const refreshed=await record('P7EH',{inspection:inspected.id,reviewedOn:'2025-06-10',nextOn:'2025-11-01'});
    // A later observation at the same physical drain with good flow clears its earlier requested return visit.
    const cleared=await api.post('/'+section.id+'/observations/drainage_service',{expectedRevision:section.revision,expectedSha256:section.latestSha256,
      values:{inspection:inspected.id,component:'Internal drain',location:'EAST LOW POINT',servicedOn:'2025-06-10',result:'Flow observed',work:'Cleared blockage'}});
    assert.equal(cleared.statusCode,201,cleared.body);section=cleared.json().section;
    await record('P7EG',{inspection:inspected.id,servicedOn:'2025-05-15',dueOn:'2025-05-20'});
    await record('P7EH',{inspection:inspected.id,reviewedOn:'2025-05-20',nextOn:'2025-09-15'});
    assert.deepEqual((await read()).items.map((r:{sourceEventId:string})=>r.sourceEventId),[refreshed.id]);
    const create=await f.app.inject({method:'POST',url:'/v1/operating-records/jobs',headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{branchId:f.job.branchId,customerId:f.customer.id,propertyId:f.property.id,name:'Maintenance visit',number:'EK-LATER'}});
    assert.equal(create.statusCode,201,create.body);const laterJob=create.json().record;
    const archive=async(id:string)=>f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+id,headers:{authorization:'writer','if-match':'1'},payload:{state:'archived'}});
    assert.equal((await archive(f.job.id)).statusCode,200);row=(await read()).items[0];
    assert.deepEqual([row.sourceJobId,row.viewJobId,row.viewJobArchived],[f.job.id,laterJob.id,false]);
    const fromQueue='/v1/jobs/'+row.viewJobId+'/roof-sections/'+row.sectionId+'/events/'+row.sourceEventId+'?expectedSha256='+row.sourceSha256;
    const source=await f.app.inject({url:fromQueue,headers:{authorization:'reader'}});
    assert.equal(source.statusCode,200,source.body);assert.equal(source.json().event.id,refreshed.id);
    assert.equal((await archive(laterJob.id)).statusCode,200);row=(await read()).items[0];
    assert.deepEqual([row.viewJobId,row.viewJobArchived],[f.job.id,true]);
    const reopened=await f.app.inject({method:'POST',url:'/v1/operating-records/jobs',headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{branchId:f.job.branchId,customerId:f.customer.id,propertyId:f.property.id,name:'Record site retirement',number:'EK-RETIRE'}});
    assert.equal(reopened.statusCode,201,reopened.body);
    const retire=await f.app.inject({method:'POST',url:'/v1/jobs/'+reopened.json().record.id+'/roof-sections/'+section.id+'/observations/retire',
      headers:{authorization:'writer','idempotency-key':randomUUID()},payload:{expectedRevision:section.revision,expectedSha256:section.latestSha256,
      values:{retiredOn:'2026-05-02',reason:'Section removed',source:'Closeout inspection',detail:'Retired by field supervisor'}}});
    assert.equal(retire.statusCode,201,retire.body);assert.deepEqual((await read()).items,[]);
    assert.equal((await req({asOf:'2025-02-29'})).statusCode,400);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await req()).statusCode,403);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
