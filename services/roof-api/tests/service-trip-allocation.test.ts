import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {addDispatchJob} from './helpers/service-dispatch-fixture.js';

test('a shared vehicle trip apportions mileage across tickets and branches without charging the full distance twice',async()=>{
  const f=await serviceTicketFixture();
  try{
    const first=await f.open(),job=await addDispatchJob(f,'ER-OTHER','offsite');
    const post=(path:string,actor:string,payload:object)=>f.app.inject({method:'POST',url:path,headers:{authorization:actor,'idempotency-key':randomUUID()},payload});
    const other='/v1/jobs/'+job.id+'/service-tickets';
    const response=await post(other,'offsite',{jobRevision:job.revision,values:first.intake.values});
    assert.equal(response.statusCode,201,response.body);
    const second=response.json().ticket;
    const data={traveledOn:'2025-05-02',vehicle:'Truck 17',driver:'Pat',startTenths:100,endTenths:200,allocatedTenths:75,reference:'T-25',purpose:'Two service sites'};
    const route=(base:string,id:string)=>base+'/'+id+'/observations/service_trip';
    const head=(ticket:typeof first,values:typeof data)=>({expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values});
    const journey=await post(route(f.path,first.id),'writer',head(first,data));assert.equal(journey.statusCode,201,journey.body);
    const act=(changes:Partial<typeof data>)=>post(route(other,second.id),'offsite',head(second,{...data,...changes}));
    assert.equal((await act({vehicle:'TRUCK  17',allocatedTenths:26})).statusCode,400);
    assert.equal((await act({reference:'Other trip',allocatedTenths:1})).statusCode,400);
    assert.equal((await act({startTenths:110,allocatedTenths:1})).statusCode,400);
    const remaining=await act({allocatedTenths:25});assert.equal(remaining.statusCode,201,remaining.body);
  }finally{await f.close();}
});
