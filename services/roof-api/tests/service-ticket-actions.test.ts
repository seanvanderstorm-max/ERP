import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {sampleFields,serviceCases,servicePrerequisites} from './helpers/service-ticket-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

for(const [phase,scenario] of Object.entries(serviceCases)){
  if(scenario.kind==='intake')continue; // The intake contract has its own fresh job and cross-company tests.
  test(phase+' records '+scenario.kind+' only against the selected ticket revision',async()=>{
    const f=await serviceTicketFixture();
    try{
      const {ticket,events,values}=await servicePrerequisites(f,phase),before=await f.effects(),key=randomUUID();
      const path='/'+ticket.id+'/observations/'+scenario.kind;
      const payload={expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values};
      const denied=await f.post(path,payload,randomUUID(),'reader');assert.equal(denied.statusCode,403,denied.body);
      const wrongScope=await f.post(path,payload,randomUUID(),'offsite');assert.ok([403,404].includes(wrongScope.statusCode),wrongScope.body);
      assert.ok(scenario.invalid,'Supply a specific invalid example for '+phase);
      const invalid=await f.post(path,{...payload,values:{...values,...sampleFields(scenario.invalid,events)}});
      assert.equal(invalid.statusCode,scenario.invalidStatus??400,invalid.body);
      const stale=await f.post(path,{...payload,expectedSha256:'0'.repeat(64)});
      assert.equal(stale.statusCode,409,stale.body);
      const saved=await f.post(path,payload,key);assert.equal(saved.statusCode,201,saved.body);
      const {event,ticket:updated}=saved.json();
      assert.deepEqual(event.values,values);
      assert.equal(event.kind,scenario.kind);assert.equal(event.revision,ticket.revision+1);
      assert.equal(event.previousSha256,ticket.latestSha256);assert.equal(updated.latestSha256,event.sha256);
      assert.equal(updated.status,scenario.status??ticket.status);
      if(scenario.summary!==undefined)assert.equal(event.summary,scenario.summary);
      const replay=await f.post(path,payload,key);assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(replay.json().event,event);
      if(scenario.successThenInvalid){
        events.set(phase,event);
        const repeat=await f.post(path,{expectedRevision:updated.revision,expectedSha256:updated.latestSha256,
          values:{...values,...sampleFields(scenario.successThenInvalid,events)}});
        if(scenario.successThenInvalidStatus!==undefined)assert.equal(repeat.statusCode,scenario.successThenInvalidStatus,repeat.body);
        else assert.ok([400,409].includes(repeat.statusCode),repeat.body);
      }
      const history=await f.get('/'+ticket.id+'/history','reader');assert.deepEqual(history.json().items[0],event);
      const detail=await f.get('/'+ticket.id);assert.deepEqual(detail.json().ticket,updated);
      assert.deepEqual(await f.effects(),before);
    }finally{await f.close();}
  });
}
