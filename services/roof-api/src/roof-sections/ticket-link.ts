import type {PoolClient} from 'pg';
import {ApiError} from '../domain/errors.js';
import {eventOf} from '../service-tickets/http.js';
import type {Row} from './register.js';

// Both the selector and write validation join the current job identity and the retained intake.
// The selector excludes past associations; service ticket histories and sections are append-only.
const eligible=`SELECT t.id,t.number,t.job_id,t.branch_id,t.property_id,j.number AS job_number,to_jsonb(i) AS intake
  FROM roof_ops.service_ticket t
  JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id,j.property_id)=
    (t.tenant_id,t.entity_id,t.job_id,t.branch_id,t.customer_id,t.property_id)
  JOIN roof_ops.service_ticket_event i ON (i.tenant_id,i.entity_id,i.ticket_id,i.revision)=(t.tenant_id,t.entity_id,t.id,1)
  WHERE t.branch_id=$1 AND t.customer_id=$2 AND t.property_id=$3 AND NOT EXISTS (
    SELECT 1 FROM roof_ops.roof_section_event e WHERE e.tenant_id=t.tenant_id AND e.entity_id=t.entity_id AND e.section_id=$4
    AND e.kind='service_link' AND e.event#>>'{values,ticket}'=t.id::text)`;

function mapTicket(row:Row){
  const intake=eventOf(row.intake);
  if(intake.kind!=='intake'||intake.ticketId!==row.id||intake.jobId!==row.job_id||typeof intake.values.subject!=='string')
    throw new ApiError('SERVICE_TICKET_INTEGRITY',503,'The linked service ticket could not be verified.');
  return {id:row.id,number:row.number,jobId:row.job_id,jobNumber:row.job_number,branchId:row.branch_id,propertyId:row.property_id,subject:intake.values.subject};
}
const scope=(job:Row,sectionId:string)=>[job.branch_id,job.customer_id,job.property_id,sectionId];
export async function ticketChoices(c:PoolClient,job:Row,sectionId:string,after:string|null,limit:number){
  const {rows}=await c.query(eligible+' AND ($5::uuid IS NULL OR t.id>$5) ORDER BY t.id LIMIT $6',[...scope(job,sectionId),after,limit+1]);
  const items=rows.slice(0,limit).map(mapTicket);
  return {items,nextAfterId:rows.length>limit?items.at(-1)!.id:null};
}
export async function linkedTicketSummary(c:PoolClient,job:Row,sectionId:string,ticketId:string){
  const {rows}=await c.query(eligible+' AND t.id=$5',[...scope(job,sectionId),ticketId]);
  if(!rows.length)throw new ApiError('INVALID_REQUEST',400,'Select an available service ticket for this property and branch.');
  const ticket=mapTicket(rows[0]);
  return ticket.jobNumber+' · Ticket #'+ticket.number+' · '+ticket.subject;
}
