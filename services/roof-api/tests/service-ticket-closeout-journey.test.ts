import assert from 'node:assert/strict';
import {test} from 'node:test';
import {serviceTicketFixture,type TicketValues} from './helpers/service-ticket-fixture.js';

test('service closeout preserves material balances and requires resolved work, then reopening restores an actionable follow-up',async()=>{
  const f=await serviceTicketFixture();
  try {
    const before=await f.effects();
    let ticket=await f.open();
    const path='/'+ticket.id+'/observations/';
    const append=(kind:string,values:TicketValues)=>f.post(path+kind,{
      expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values});
    async function save(kind:string,values:TicketValues){
      const response=await append(kind,values);
      assert.equal(response.statusCode,201,response.body);
      ticket=response.json().ticket;
      return response.json().event;
    }
    const day='2025-05-05';
    const materials=await save('material',{material:'Flashing',quantity:5,unit:'Each',neededOn:day,detail:'Counterflashing pieces'});
    const pickup={request:materials.id,quantity:3,receivedOn:day,receivedBy:'Crew lead',source:'Yard receipt 105'};
    const competing=await Promise.all([append('pickup',pickup),append('pickup',{...pickup,source:'Second device'})]);
    assert.deepEqual(competing.map(r=>r.statusCode).sort(),[201,409]);
    const accepted=competing.find(r=>r.statusCode===201)!.json();
    assert.equal(accepted.event.summary,'2 remaining (Each)');
    ticket=accepted.ticket;
    assert.equal((await append('pickup',pickup)).statusCode,400);
    assert.equal((await save('pickup',{...pickup,quantity:2,source:'Yard receipt 106'})).summary,'0 remaining (Each)');

    const repair=await save('repair',{completedOn:day,technician:'Crew lead',area:'North slope',performed:'Replaced counterflashing'});
    const close={closedOn:day,disposition:'Repair completed',reviewedBy:'Service manager',summary:'Repairs reviewed'};
    assert.equal((await append('close',{...close,closedOn:'2025-05-04'})).statusCode,400);
    const quality=await save('quality',{repair:repair.id,checkedOn:day,method:'Site inspection',outcome:'Corrective work needed',findings:'Loose corner'});
    assert.equal((await append('close',close)).statusCode,400);
    await save('correction',{quality:quality.id,owner:'Crew lead',correctedOn:day,work:'Secured loose corner'});
    const hold=await save('weather_hold',{reason:'Rain',startedOn:day,checkOn:day,impact:'Return visit postponed'});
    assert.equal((await append('close',close)).statusCode,400);
    await save('weather_release',{hold:hold.id,releasedOn:day,visitOn:day,confirmedBy:'Service manager',reason:'Visit resumed'});
    await save('close',close);
    assert.equal(ticket.status,'closed');
    await save('reopen',{reason:'Owner requested another visit',reportedBy:'Owner',reopenedOn:'2025-05-08',followUpOn:'2025-05-09'});
    assert.equal(ticket.status,'open');
    assert.equal((await append('close',close)).statusCode,400);
    const counts=await f.app.inject({url:'/v1/service-dispatch/metrics?asOf=2025-05-10',headers:{authorization:'reader'}});
    assert.equal(counts.statusCode,200,counts.body);
    assert.deepEqual([counts.json().counts.total,counts.json().counts.open,counts.json().counts.closed,counts.json().counts.overdue],[1,1,0,1]);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});

