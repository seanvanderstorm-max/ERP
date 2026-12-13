import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {sampleFields} from './helpers/service-ticket-cases.js';
import {billingCases,billingFixture,billingSetup} from './helpers/service-billing-cases.js';

for(const [phase,scenario] of Object.entries(billingCases)){
  test(phase+' preserves private ticket billing evidence for '+scenario.kind,async()=>{
    const fixture=await billingFixture();
    try{
      const {f,actors}=fixture;
      const before=await f.effects(),s=await billingSetup(fixture,phase);
      const fieldHistory=()=>f.get('/'+s.ticket.id+'/history','reader');
      const fieldBefore=await fieldHistory();assert.equal(fieldBefore.statusCode,200,fieldBefore.body);
      const actor=scenario.actor??'writer',payload=await s.command(s.values),key=randomUUID();
      const definition=await s.get('/forms/'+scenario.kind,actor);
      assert.equal(definition.statusCode,200,definition.body);assert.equal(definition.json().form.kind,scenario.kind);
      assert.equal((await s.get('','field')).statusCode,403);
      assert.equal((await s.get('/history','reader')).statusCode,403);
      for(const blocked of ['view','field','reader','outside','foreign']){
        const denied=await s.post(scenario.kind,payload,blocked);
        assert.ok([403,404].includes(denied.statusCode),denied.body);
      }
      for(const stale of [{expectedRevision:payload.expectedRevision+1,expectedSha256:payload.expectedSha256??'0'.repeat(64)},
        {expectedTicketSha256:'0'.repeat(64)}]){
        const denied=await s.post(scenario.kind,{...payload,...stale},actor);
        assert.equal(denied.statusCode,409,denied.body);
      }
      const bad=await s.post(scenario.kind,{...payload,values:{...s.values,...sampleFields(scenario.invalid,s.events)}},actor);
      if(scenario.invalidStatus)assert.equal(bad.statusCode,scenario.invalidStatus,bad.body);
      else assert.ok([400,409].includes(bad.statusCode),bad.body);
      const reference=Object.entries(scenario.values).find(([,v])=>v&&typeof v==='object'&&(!v.field));
      if(reference){
        const wrong=await s.post(scenario.kind,{...payload,values:{...s.values,[reference[0]]:randomUUID()}},actor);
        assert.ok([400,404,409].includes(wrong.statusCode),wrong.body);
      }
      const response=await s.post(scenario.kind,payload,actor,key);
      assert.equal(response.statusCode,201,response.body);
      const {event,replayed}=response.json();
      assert.equal(replayed,false);assert.equal(event.kind,scenario.kind);assert.equal(event.ticketId,s.ticket.id);
      assert.equal(event.jobId,f.job.id);assert.equal(event.actor,actors[actor]!.subject);
      assert.equal(event.revision,payload.expectedRevision+1);assert.equal(event.previousSha256,payload.expectedSha256);
      assert.equal(event.ticketRevision,s.ticket.revision);assert.equal(event.ticketSha256,s.ticket.latestSha256);
      assert.deepEqual(event.values,s.values);
      const {sha256,...source}=event;assert.equal(proposalHash(source),sha256);
      if(scenario.amountCents!==undefined)assert.equal(event.amountCents,scenario.amountCents);
      if(scenario.summary!==undefined)assert.equal(event.summary,scenario.summary);
      const replay=await s.post(scenario.kind,payload,actor,key);
      assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().replayed,true);
      assert.deepEqual(replay.json().event,event);
      if(scenario.successThenInvalid){
        s.events.set(phase,event);
        const duplicate=await s.post(scenario.kind,await s.command({...s.values,...sampleFields(scenario.successThenInvalid,s.events)}),actor);
        if(scenario.successThenInvalidStatus)assert.equal(duplicate.statusCode,scenario.successThenInvalidStatus,duplicate.body);
        else assert.ok([400,409].includes(duplicate.statusCode),duplicate.body);
      }
      const history=await s.get('/history?limit=1','view');assert.equal(history.statusCode,200,history.body);
      assert.deepEqual(history.json().items,[event]);
      assert.deepEqual((await fieldHistory()).json(),fieldBefore.json());
      assert.deepEqual(await f.effects(),before);
    }finally{await fixture.close();}
  });
}
