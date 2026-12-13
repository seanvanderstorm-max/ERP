import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {addDispatchJob,dispatchTicket} from './helpers/service-dispatch-fixture.js';
import {openingValues,serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('concurrent tickets share a technician clock across branches and a void releases the interval',async()=>{
  const f=await serviceTicketFixture();
  try{
    const a=await dispatchTicket(f,f.job,openingValues),other=await addDispatchJob(f,'EV-OTHER','offsite');
    const b=await dispatchTicket(f,other,openingValues,'offsite');
    const entries=[{base:f.path,t:a,actor:'writer'},{base:'/v1/jobs/'+other.id+'/service-tickets',t:b,actor:'offsite'}];
    const time={technician:'Crew 23',workedOn:'2025-05-06',startTime:'10:30',endTime:'11:15',work:'Checked flashing.'};
    const post=(i:number,set:object)=>{
      const e=entries[i]!,h=e.t.head();
      return f.app.inject({method:'POST',url:e.base+'/'+e.t.id+'/observations/labor_time',headers:{authorization:e.actor,
        'idempotency-key':randomUUID()},payload:{expectedRevision:h.revision,expectedSha256:h.latestSha256,values:{...time,...set}}});
    };
    const result=await Promise.all([post(0,{}),post(1,{technician:'ＣＲＥＷ   23'})]);
    assert.deepEqual(result.map(r=>r.statusCode).sort(),[201,400]);
    const separate=await addDispatchJob(f,'EV-B','otherCompany'),foreign=await dispatchTicket(f,separate,openingValues,'otherCompany');
    assert.equal((await foreign.record('labor_time',time)).kind,'labor_time');
    const winner=result.findIndex(r=>r.statusCode===201),loser=1-winner,record=result[winner]!.json(),e=entries[winner]!;
    const voided=await f.app.inject({method:'POST',url:e.base+'/'+e.t.id+'/observations/labor_void',
      headers:{authorization:e.actor,'idempotency-key':randomUUID()},payload:{expectedRevision:record.ticket.revision,
        expectedSha256:record.ticket.latestSha256,values:{labor:record.event.id,voidedOn:'2025-05-06',reason:'Time belongs on the other visit'}}});
    assert.equal(voided.statusCode,201,voided.body);
    const reassigned=await post(loser,{});assert.equal(reassigned.statusCode,201,reassigned.body);
  }finally{await f.close();}
});
