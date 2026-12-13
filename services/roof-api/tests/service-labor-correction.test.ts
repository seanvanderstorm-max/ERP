import assert from 'node:assert/strict';
import {test} from 'node:test';
import {serviceTicketFixture,type TicketValues} from './helpers/service-ticket-fixture.js';

test('voiding one time entry frees only that technician interval for replacement',async()=>{
  const f=await serviceTicketFixture();
  try{
    let ticket=await f.open();
    const fields={technician:'Tech A',workedOn:'2025-05-01',startTime:'08:00',endTime:'09:00',work:'Installed flashing'};
    async function record(kind:string,values:TicketValues,expected:number){
      const response=await f.post('/'+ticket.id+'/observations/'+kind,{values,expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256});
      assert.equal(response.statusCode,expected,response.body);
      if(expected===201){ticket=response.json().ticket;return response.json().event;}
    }
    const first=await record('labor_time',fields,201);
    await record('labor_time',{...fields,startTime:'09:00',endTime:'10:00'},201);
    await record('labor_void',{labor:first.id,voidedOn:'2025-05-02',reason:'Actual start time was 08:20'},201);
    await record('labor_time',{...fields,startTime:'08:20',endTime:'09:10'},400);
    const corrected=await record('labor_time',{...fields,startTime:'08:20'},201);
    assert.equal(corrected.summary,'40 minutes of onsite work');
    const entries=(await f.get('/'+ticket.id+'/history')).json().items;
    assert.ok(entries.some((e:{sha256:string})=>e.sha256===first.sha256));
  }finally{await f.close();}
});
