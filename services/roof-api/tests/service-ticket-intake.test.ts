import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {openingValues,serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('dispatch opens a service ticket on a manually entered job and preserves the exact intake on retry',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),payload={jobRevision:f.job.revision,values:openingValues},key=randomUUID();
    const initial=await f.get();assert.equal(initial.statusCode,200,initial.body);assert.deepEqual(initial.json().items,[]);
    const invalid=await f.post('',{...payload,values:{...openingValues,priority:'unranked'}});
    assert.equal(invalid.statusCode,400,invalid.body);
    assert.equal((await f.post('',{...payload,jobRevision:f.job.revision+1})).statusCode,409);
    assert.equal((await f.post('',payload,randomUUID(),'reader')).statusCode,403);
    const created=await f.post('',payload,key);assert.equal(created.statusCode,201,created.body);
    const {ticket,event}=created.json();
    assert.deepEqual([ticket.jobId,ticket.branchId,ticket.customerId,ticket.propertyId,ticket.jobRevision,ticket.number,ticket.revision,ticket.status],
      [f.job.id,f.job.branchId,f.customer.id,f.property.id,f.job.revision,1,1,'open']);
    assert.match(ticket.latestSha256,/^[a-f0-9]{64}$/);
    assert.deepEqual(ticket.intake.values,openingValues);assert.deepEqual(event.values,openingValues);
    assert.equal(event.sha256,ticket.latestSha256);assert.equal(event.previousSha256,null);
    assert.equal(event.actor,f.writer.subject);assert.equal(event.ticketId,ticket.id);
    const replay=await f.post('',payload,key);assert.equal(replay.statusCode,200,replay.body);
    assert.equal(replay.json().replayed,true);assert.deepEqual(replay.json().event,event);
    assert.equal((await f.post('',{...payload,values:{...openingValues,subject:'Different report'}},key)).statusCode,409);
    const second=await f.open({...openingValues,subject:'Another service inquiry'});assert.equal(second.number,2);
    const firstPage=await f.get('?limit=1');assert.equal(firstPage.statusCode,200,firstPage.body);
    assert.deepEqual(firstPage.json().items.map((r:{id:string})=>r.id),[second.id]);
    const secondPage=await f.get('?limit=1&beforeNumber='+firstPage.json().nextBeforeNumber);
    assert.deepEqual(secondPage.json().items.map((r:{id:string})=>r.id),[ticket.id]);
    assert.equal(secondPage.json().nextBeforeNumber,null);
    const detail=await f.get('/'+ticket.id,'reader');assert.equal(detail.statusCode,200,detail.body);
    assert.deepEqual(detail.json().ticket,ticket);
    const history=await f.get('/'+ticket.id+'/history','reader');assert.deepEqual(history.json().items,[event]);
    for(const actor of ['offsite','otherCompany']){
      for(const suffix of ['', '/'+ticket.id, '/'+ticket.id+'/history']){
        const denied=await f.get(suffix,actor);assert.ok([403,404].includes(denied.statusCode),denied.body);
        assert.ok(!denied.body.includes(openingValues.subject)&&!denied.body.includes(openingValues.reportedBy));
      }
    }
    const secondProperty=await f.app.inject({method:'POST',url:'/v1/operating-records/properties',headers:{authorization:'writer','idempotency-key':randomUUID()},
      payload:{customerId:f.customer.id,addressLine1:'56 Service Way',city:'Fort Worth',stateCode:'TX',postalCode:'76102'}});
    assert.equal(secondProperty.statusCode,201,secondProperty.body);
    const reassignment=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+f.job.id,
      headers:{authorization:'writer','if-match':'"'+f.job.revision+'"','idempotency-key':randomUUID()},payload:{propertyId:secondProperty.json().record.id}});
    assert.equal(reassignment.statusCode,409,reassignment.body);
    assert.equal((await f.get('/'+ticket.id)).json().ticket.propertyId,f.property.id);
    const archived=await f.app.inject({method:'PATCH',url:'/v1/operating-records/jobs/'+f.job.id,
      headers:{authorization:'writer','if-match':'"'+f.job.revision+'"','idempotency-key':randomUUID()},payload:{state:'archived'}});
    assert.equal(archived.statusCode,200,archived.body);
    assert.equal((await f.post('',{...payload,jobRevision:archived.json().record.revision})).statusCode,409);
    assert.equal((await f.get('/'+ticket.id,'reader')).statusCode,200);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await f.get('/'+ticket.id,'reader')).statusCode,403);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
