import assert from 'node:assert/strict';
import {test} from 'node:test';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('onsite technician intervals use exact wall-clock minutes and reject overlapping work on the same ticket',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),ticket=await f.open(),path='/'+ticket.id+'/observations/labor_time';
    let head=ticket;
    const fields={technician:'Tech A',workedOn:'2025-05-01',startTime:'09:55',endTime:'10:10',work:'Inspected drains.'};
    const payload=(values:typeof fields)=>({expectedRevision:head.revision,expectedSha256:head.latestSha256,values});
    for(const changes of [{startTime:'9:55'},{endTime:'24:00'},{startTime:'10:10'},{endTime:'08:10'},{workedOn:'2100-01-01'}]){
      const bad=await f.post(path,payload({...fields,...changes}));assert.equal(bad.statusCode,400,bad.body);
    }
    const [a,b]=await Promise.all([
      f.post(path,payload(fields)),f.post(path,payload({...fields,technician:'TECH   A',work:'Second device'}))
    ]);
    assert.deepEqual([a.statusCode,b.statusCode].sort(),[201,409]);
    const success=(a.statusCode===201?a:b).json();head=success.ticket;
    assert.equal(success.event.summary,'15 minutes of onsite work');
    for(const changes of [{},{startTime:'09:54',endTime:'10:11'},{startTime:'09:59'},{endTime:'10:00'}]){
      const overlap=await f.post(path,payload({...fields,technician:'Ｔech  A',...changes}));
      assert.equal(overlap.statusCode,400,overlap.body);
    }
    const append=async(values:typeof fields,summary:string)=>{
      const res=await f.post(path,payload(values));assert.equal(res.statusCode,201,res.body);
      head=res.json().ticket;assert.equal(res.json().event.summary,summary);
    };
    await append({...fields,startTime:'10:10',endTime:'10:11'},'1 minute of onsite work');
    await append({...fields,endTime:'09:55',startTime:'09:54'},'1 minute of onsite work');
    await append({...fields,technician:'Tech B'},'15 minutes of onsite work');
    await append({...fields,workedOn:'2025-05-02',startTime:'00:00',endTime:'23:59'},'1439 minutes of onsite work');
    assert.equal(head.revision,6);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
