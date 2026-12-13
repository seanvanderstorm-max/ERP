import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import type {Values} from './forms.js';
import {eventOf} from './http.js';

const key=(v:unknown)=>String(v).normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const reject=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};

// Called inside the same entity-wide scheduler lock as every service-ticket write.
export async function checkTripAllocation(c:PoolClient,ctx:RequestContext,ticketId:string,values:Values){
  const {rows}=await c.query(`SELECT * FROM roof_ops.service_ticket_event
    WHERE tenant_id=$1 AND entity_id=$2 AND ticket_id<>$3 AND kind='service_trip'
      AND event#>>'{values,traveledOn}'=$4`,[ctx.tenantId,ctx.entityId,ticketId,values.traveledOn]);
  const vehicle=key(values.vehicle),reference=key(values.reference);
  const start=Number(values.startTenths),end=Number(values.endTenths);
  let allocated=Number(values.allocatedTenths);
  for(const row of rows){
    const other=eventOf(row).values;
    if(key(other.vehicle)!==vehicle)continue;
    const priorStart=Number(other.startTenths),priorEnd=Number(other.endTenths);
    if(key(other.reference)!==reference){
      if(priorStart<end&&start<priorEnd)reject('The vehicle has a conflicting odometer interval for this date.');
      continue;
    }
    if(priorStart!==start||priorEnd!==end)reject('Use the original odometer readings for this shared trip.');
    allocated+=Number(other.allocatedTenths);
  }
  if(allocated>end-start)reject('Ticket allocations exceed the mileage available on the shared trip.');
}
