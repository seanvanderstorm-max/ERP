import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {addDispatchJob} from './helpers/service-dispatch-fixture.js';
import {registrationValues,sectionTestApi} from './helpers/roof-section-cases.js';

test('the property timeline traverses all recorded sections across jobs, pins each source, and excludes other branches and properties',async()=>{
  const f=await serviceTicketFixture();
  try{
    const api=sectionTestApi(f);
    const makeJob=async(actor:'writer'|'offsite',number:string)=>{
      const r=await f.app.inject({method:'POST',url:'/v1/operating-records/jobs',headers:{authorization:actor,'idempotency-key':randomUUID()},
        payload:{branchId:f[actor].branchIds[0],customerId:f.customer.id,propertyId:f.property.id,name:'Timeline job',number}});
      assert.equal(r.statusCode,201,r.body);return r.json().record;
    };
    const viewing=await makeJob('writer','EJ-VIEW'),off=await makeJob('offsite','EJ-OFF'),other=await addDispatchJob(f,'EJ-OTHER');
    const base=(id:string)=>'/v1/jobs/'+id+'/roof-sections';
    const read=(suffix:string,job=f.job.id,actor='reader')=>f.app.inject({url:base(job)+suffix,headers:{authorization:actor}});
    const timeline=async(q:Record<string,string>={},job=f.job.id)=>{
      const r=await read('/timeline?'+new URLSearchParams(q),job);assert.equal(r.statusCode,200,r.body);return r.json();
    };
    assert.deepEqual(await timeline(),{items:[],nextCursor:null});
    const a=await api.post('',{jobRevision:1,values:registrationValues}),b=await api.post('',{jobRevision:1,values:{...registrationValues,name:'East'}});
    assert.equal(a.statusCode,201,a.body);assert.equal(b.statusCode,201,b.body);
    const s=a.json().section,second=b.json().section;
    const later=await f.app.inject({method:'POST',url:base(viewing.id)+'/'+s.id+'/observations/installation',
      headers:{authorization:'writer','idempotency-key':randomUUID()},payload:{expectedRevision:s.revision,expectedSha256:s.latestSha256,
        values:{basis:'Documented',installedOn:'2017-01-01',source:'Roof repair record'}}});
    assert.equal(later.statusCode,201,later.body);
    const archive=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+f.job.id,headers:{authorization:'writer','if-match':'1'},payload:{state:'archived'}});
    assert.equal(archive.statusCode,200,archive.body);
    const expected=[a.json().event,b.json().event,later.json().event];
    const seen:string[]=[];
    let cursor:string|null=null;
    do{
      const result=await timeline({limit:'1',...(cursor?{cursor}:{})},viewing.id);
      assert.equal(result.items.length,1);
      const item=result.items[0],event=expected.find(e=>e.id===item.event.id);
      assert.deepEqual(item.event,event);assert.equal(item.sourceJobId,event.jobId);assert.equal(item.sectionId,event.sectionId);
      const detail=await read('/'+item.sectionId+'/events/'+event.id+'?expectedSha256='+event.sha256,viewing.id);
      assert.equal(detail.statusCode,200,detail.body);assert.deepEqual(detail.json().event,event);
      assert.ok(!seen.includes(event.id));seen.push(event.id);cursor=result.nextCursor;
    }while(cursor);
    assert.equal(seen.length,3);
    assert.deepEqual((await timeline({kind:'installation',sectionId:s.id},viewing.id)).items.map((i:{event:{id:string}})=>i.event.id),[later.json().event.id]);
    const first=await timeline({limit:'1'},viewing.id);
    assert.equal((await read('/timeline?'+new URLSearchParams({kind:'register',limit:'1',cursor:first.nextCursor}),viewing.id)).statusCode,400);
    assert.deepEqual((await read('/timeline',off.id,'offsite')).json().items,[]);
    assert.deepEqual((await read('/timeline',other.id)).json().items,[]);
    assert.equal((await read('/timeline?sectionId='+s.id,off.id,'offsite')).statusCode,404);
    assert.equal((await read('/'+second.id+'/events/'+a.json().event.id,viewing.id)).statusCode,404);
    assert.equal((await read('/'+s.id+'/events/'+a.json().event.id+'?expectedSha256='+'f'.repeat(64),viewing.id)).statusCode,409);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'properties:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await read('/timeline',viewing.id)).statusCode,403);
    assert.equal((await read('/'+s.id+'/events/'+a.json().event.id,viewing.id)).statusCode,403);
  }finally{await f.close();}
});
