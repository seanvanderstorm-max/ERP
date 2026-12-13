import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {openingValues,serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('effective service priority follows the latest triage while old receipts keep the priority recorded at their revision',async()=>{
  const f=await serviceTicketFixture();
  try{
    const openCommand={jobRevision:f.job.revision,values:{...openingValues,priority:'routine'}},openKey=randomUUID();
    const opened=await f.post('',openCommand,openKey);assert.equal(opened.statusCode,201,opened.body);
    let ticket=opened.json().ticket;
    const detail='/'+ticket.id;
    async function visible(expected:string){
      const list=await f.get('','reader'),entry=await f.get(detail,'reader');
      assert.equal(list.statusCode,200,list.body);assert.equal(entry.statusCode,200,entry.body);
      assert.equal(list.json().items[0].effectivePriority,expected);assert.equal(entry.json().ticket.effectivePriority,expected);
      assert.equal(entry.json().ticket.intake.values.priority,'routine');
    }
    async function record(kind:string,values:object){
      const url=detail+'/observations/'+kind,key=randomUUID(),payload={expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values};
      const r=await f.post(url,payload,key);assert.equal(r.statusCode,201,r.body);
      ticket=r.json().ticket;return {key,payload,url,event:r.json().event};
    }
    assert.equal(ticket.effectivePriority,'routine');await visible('routine');
    const triage={category:'Repair',priority:'Urgent',assessment:'Water entering roof deck',reviewedOn:'2025-05-01'};
    const escalation=await record('triage',triage);assert.equal(ticket.effectivePriority,'urgent');await visible('urgent');
    const callback=await record('callback',{contact:'Homeowner',outcome:'Reached customer',calledOn:'2025-05-02',note:'Crew is en route'});
    assert.equal(ticket.effectivePriority,'urgent');await visible('urgent');
    await record('triage',{...triage,priority:'Routine',assessment:'Temporary repair is holding',reviewedOn:'2025-05-03'});
    assert.equal(ticket.effectivePriority,'routine');await visible('routine');
    for(const old of [escalation,callback]){
      const r=await f.post(old.url,old.payload,old.key);assert.equal(r.statusCode,200,r.body);
      assert.equal(r.json().ticket.effectivePriority,'urgent');
      assert.deepEqual(r.json().event,old.event);
    }
    const openReplay=await f.post('',openCommand,openKey);assert.equal(openReplay.statusCode,200);
    assert.equal(openReplay.json().ticket.effectivePriority,'routine');
    assert.equal((await f.get(detail+'/history')).json().items.length,4);
    await visible('routine');
  }finally{await f.close();}
});
