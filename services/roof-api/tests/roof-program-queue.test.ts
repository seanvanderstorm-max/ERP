import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {sectionCases,sectionPrerequisites,caseValues} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('warranty queue moves a registration deadline to provider follow-up and preserves the exact historical source job',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),seed=await sectionPrerequisites(f,'P7FS'),path='/'+seed.section.id;
    let section=seed.section;
    const refs=seed.refs;
    const add=async(phase:string,changes:Record<string,string>={})=>{
      const spec=sectionCases[phase]!,response=await seed.api.post(path+'/observations/'+spec.kind,{
        expectedRevision:section.revision,expectedSha256:section.latestSha256,values:{...caseValues(spec.values,refs),...changes}});
      assert.equal(response.statusCode,201,response.body);section=response.json().section;
      const event=response.json().event;refs.set(phase,event.id);return event;
    };
    const read=(params:Record<string,string>={},actor='reader')=>f.app.inject({
      url:'/v1/roof-programs/warranty/work?'+new URLSearchParams({asOf:'2025-05-30',...params}),headers:{authorization:actor}});
    const a=await add('P7FS');
    const res=await read({kind:'registration_due',due:'today'});
    assert.equal(res.statusCode,200,res.body);assert.match(String(res.headers['cache-control']),/no-store/);
    const [row]=res.json().items;
    assert.deepEqual([row.sectionId,row.sourceEventId,row.sourceSha256,row.dueOn,row.owner],[section.id,a.id,a.sha256,'2025-05-30',a.values.owner]);
    assert.equal((await read({asOf:'2025-05-31',due:'overdue',kind:'registration_due'})).json().items.length,1);
    assert.deepEqual((await read({asOf:'2025-05-29',due:'overdue'})).json().items,[]);
    for(const who of ['offsite','otherCompany'])assert.deepEqual((await read({},who)).json().items,[]);
    const b=await add('P7FT');
    assert.deepEqual((await read({kind:'registration_due'})).json().items,[]);
    assert.equal((await read()).json().items.some((item:{sourceEventId:string})=>item.sourceEventId===b.id),true);
    const r=await add('P7FU');
    assert.equal((await read({kind:'registration_correction'})).json().items[0].sourceSha256,r.sha256);
    const newJob=await f.app.inject({method:'POST',url:'/v1/operating-records/jobs',headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{branchId:f.job.branchId,customerId:f.customer.id,propertyId:f.property.id,number:'PROGRAMS-NEW',name:'New service job at same site'}});
    assert.equal(newJob.statusCode,201,newJob.body);
    const alternate=newJob.json().record;
    const archive=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+f.job.id,headers:{authorization:'writer','if-match':'1'},payload:{state:'archived'}});
    assert.equal(archive.statusCode,200,archive.body);
    const record=(await read({kind:'registration_correction'})).json().items[0];
    assert.equal(record.viewJobId,alternate.id);assert.equal(record.sourceJobId,f.job.id);
    const source=await f.app.inject({url:'/v1/jobs/'+record.viewJobId+'/roof-sections'+path+'/events/'+r.id+'?expectedSha256='+r.sha256,headers:{authorization:'reader'}});
    assert.equal(source.statusCode,200,source.body);assert.deepEqual(source.json().event,r);
    for(const query of [{asOf:'2025-02-31'},{limit:'0'},{kind:'unknown'},{due:'guess'},{unexpected:'a'}] as Record<string,string>[]){
      assert.equal((await read(query)).statusCode,400);
    }
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await read()).statusCode,403);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
