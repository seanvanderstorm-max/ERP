import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openingValues,serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {addDispatchJob,dispatchTicket} from './helpers/service-dispatch-fixture.js';

test('dispatch search respects branch visibility, literal job and ticket matching, filters and cursor scope',async()=>{
  const f=await serviceTicketFixture();
  try{
    const path='/v1/service-dispatch',asOf='2025-05-05';
    const post=(payload:object,actor='reader',query='')=>f.app.inject({
      method:'POST',url:path+'/search'+query,headers:{authorization:actor},payload
    });
    const search=async(q:string,options:Record<string,string>={})=>{
      const response=await post({q,asOf,...options});
      assert.equal(response.statusCode,200,response.body);
      assert.match(String(response.headers['cache-control']),/\bno-store\b/);
      return response.json() as {items:{ticketId:string}[];nextCursor:string|null};
    };
    const ids=(page:{items:{ticketId:string}[]})=>page.items.map(item=>item.ticketId);
    const other=await addDispatchJob(f,'DH-208'),privateJob=await addDispatchJob(f,'DH-PRIVATE','offsite');
    const foreign=await addDispatchJob(f,'DH-FOREIGN','otherCompany');
    const subject='Service leak 50%_repair';
    const a=await dispatchTicket(f,f.job,{...openingValues,subject,priority:'routine',followUpOn:'2025-05-02'});
    const b=await dispatchTicket(f,other,{...openingValues,subject:subject.toUpperCase(),priority:'urgent',followUpOn:null});
    const c=await dispatchTicket(f,other,{...openingValues,subject:'Service roof stain',priority:'routine',followUpOn:null});
    await dispatchTicket(f,privateJob,{...openingValues,subject},'offsite');
    await dispatchTicket(f,foreign,{...openingValues,subject},'otherCompany');
    assert.deepEqual(ids(await search('%_')),[a.id,b.id]);
    assert.deepEqual(ids(await search('DH-208')).sort(),[b.id,c.id].sort());
    assert.deepEqual(ids(await search('Roof DH-208')).sort(),[b.id,c.id].sort());
    assert.deepEqual(ids(await search('#1')),[a.id,b.id]);
    assert.deepEqual(ids(await search('#2')),[c.id]);
    assert.deepEqual(ids(await search('Private')),[]);
    assert.deepEqual(ids(await search(' LEAK ',{priority:'urgent'})),[b.id]);
    assert.deepEqual(ids(await search('service',{due:'overdue'})),[a.id]);
    const first=await search('Leak',{limit:'1'});
    assert.deepEqual(ids(first),[a.id]);assert.ok(first.nextCursor);
    const next=await search(' LEAK ',{limit:'1',cursor:first.nextCursor});
    assert.deepEqual(ids(next),[b.id]);assert.equal(next.nextCursor,null);
    const filters={limit:'1',asOf,cursor:first.nextCursor};
    assert.equal((await post({...filters,q:'roof'})).statusCode,400);
    assert.equal((await post({...filters,q:'leak'},'offsite')).statusCode,400);
    assert.equal((await f.app.inject({url:path+'?'+new URLSearchParams(filters),headers:{authorization:'reader'}})).statusCode,400);
    for(const bad of [{q:''},{q:'   '},{q:'x'.repeat(121)},{q:'leak\nleak'},{q:52},{q:'leak',unknownField:true}]){
      assert.equal((await post(bad)).statusCode,400);
    }
    assert.equal((await post({q:'term'},'reader','?q=term')).statusCode,400);
    const metrics=await f.app.inject({url:path+'/metrics?asOf='+asOf,headers:{authorization:'reader'}});
    assert.equal(metrics.statusCode,200,metrics.body);assert.equal(metrics.json().counts.total,3);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await post({q:'leak'})).statusCode,403);
  }finally{await f.close();}
});
