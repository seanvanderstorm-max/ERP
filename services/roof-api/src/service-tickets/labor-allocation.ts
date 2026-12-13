import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import type {Values} from './forms.js';
import {technicianKey} from './costing-forms.js';
import {eventOf} from './http.js';

// jobFor serializes ticket changes within the legal entity, including other branches.
export async function checkLaborAllocation(c:PoolClient,ctx:RequestContext,ticketId:string,values:Values){
  const {rows}=await c.query(`SELECT t.*,to_jsonb(v) AS correction FROM roof_ops.service_ticket_event t
    LEFT JOIN roof_ops.service_ticket_event v ON (v.tenant_id,v.entity_id,v.ticket_id)=(t.tenant_id,t.entity_id,t.ticket_id)
      AND v.kind='labor_void' AND v.event#>>'{values,labor}'=t.id::text
    WHERE t.tenant_id=$1 AND t.entity_id=$2 AND t.ticket_id<>$3 AND t.kind='labor_time'
      AND t.event#>>'{values,workedOn}'=$4 AND t.event#>>'{values,startTime}'<$5 AND $6<t.event#>>'{values,endTime}'`,
    [ctx.tenantId,ctx.entityId,ticketId,values.workedOn,values.endTime,values.startTime]);
  const worker=technicianKey(values.technician!);
  for(const row of rows){
    const event=eventOf(row);
    if(technicianKey(event.values.technician!)!==worker)continue;
    if(row.correction&&eventOf(row.correction).values.labor===event.id)continue;
    throw new ApiError('INVALID_REQUEST',400,'Choose an interval that does not overlap this technician’s recorded time.');
  }
}
