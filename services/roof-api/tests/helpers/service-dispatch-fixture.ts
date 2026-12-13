import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openingValues,type serviceTicketFixture,type TicketValues} from './service-ticket-fixture.js';

type Fixture=Awaited<ReturnType<typeof serviceTicketFixture>>;
type Actor='writer'|'offsite'|'otherCompany';
type Job={id:string;number:string;name:string;revision:number;branchId:string};

export async function addDispatchJob(f:Fixture,number:string,actor:Actor='writer'):Promise<Job>{
  const create=async(kind:string,payload:object)=>{
    const res=await f.app.inject({method:'POST',url:'/v1/operating-records/'+kind,headers:{authorization:actor,'idempotency-key':randomUUID()},payload});
    assert.equal(res.statusCode,201,res.body);return res.json().record;
  };
  const customer=await create('customers',{displayName:'Owner '+number});
  const property=await create('properties',{customerId:customer.id,addressLine1:'24 Dispatch Street',city:'Austin',stateCode:'TX',postalCode:'78701'});
  return create('jobs',{customerId:customer.id,propertyId:property.id,number,name:'Roof '+number,branchId:f[actor].branchIds[0]});
}

export async function dispatchTicket(f:Fixture,job:Job,values:TicketValues=openingValues,actor:Actor='writer'){
  const path='/v1/jobs/'+job.id+'/service-tickets';
  const post=(suffix:string,payload:object)=>f.app.inject({method:'POST',url:path+suffix,headers:{authorization:actor,'idempotency-key':randomUUID()},payload});
  const created=await post('',{jobRevision:job.revision,values});
  assert.equal(created.statusCode,201,created.body);
  let latest=created.json().ticket;
  const record=async(kind:string,fields:TicketValues)=>{
    const saved=await post('/'+latest.id+'/observations/'+kind,{expectedRevision:latest.revision,expectedSha256:latest.latestSha256,values:fields});
    assert.equal(saved.statusCode,201,saved.body);
    latest=saved.json().ticket;return saved.json().event;
  };
  return {id:latest.id as string,number:latest.number as number,record,head:()=>latest};
}
