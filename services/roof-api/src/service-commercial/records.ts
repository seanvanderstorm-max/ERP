import {ensureUniqueCreditLine,ensureUniqueInvoiceLine} from './document-reference.js';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {serviceTicketHistory} from '../service-tickets/http.js';
import {normalize,type ServiceEvent} from '../service-tickets/forms.js';
import {commercialForms,prerequisites,validateCommercial,type CommercialEvent,type CommercialForm,type CommercialSource} from './forms.js';

export const commercialReadGrants=['jobs:read','finance:read','finance:entity','cost:read','billing:read'];
export async function commercialAccess(c:PoolClient,ctx:RequestContext){
  for(const grant of commercialReadGrants)requireGrant(ctx,grant);
  const member=(await c.query('SELECT grants FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND disabled_at IS NULL',
    [ctx.tenantId,ctx.entityId,ctx.subject])).rows[0];
  if(!member||!commercialReadGrants.every(g=>member.grants.includes(g)))throw new ApiError('FORBIDDEN',403,'Current finance, service cost and billing access required.');
  return ctx.grants.filter(g=>member.grants.includes(g));
}
export const integrity=():never=>{throw new ApiError('SERVICE_COMMERCIAL_INTEGRITY',503,'Service commercial history could not be verified.');};
export function commercialEventOf(row:Record<string,any>):CommercialEvent{
  const e=row.event;
  if(!e||proposalHash(e)!==row.sha256||e.id!==row.id||e.ticketId!==row.ticket_id||e.jobId!==row.job_id||
    e.actor!==row.actor||e.kind!==row.kind||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.ticketRevision!==row.ticket_revision||e.ticketSha256!==row.ticket_sha256||!e.values||typeof e.values!=='object'||Array.isArray(e.values))return integrity();
  return {...e,sha256:row.sha256};
}
export async function commercialHistory(c:PoolClient,ticketId:string,jobId:string,field:ServiceEvent[]){
  const {rows}=await c.query('SELECT * FROM roof_ops.service_commercial_event WHERE ticket_id=$1 AND job_id=$2 ORDER BY revision',[ticketId,jobId]);
  return verifiedCommercialHistory(rows,ticketId,jobId,field);
}
export function verifiedCommercialHistory(rows:Record<string,any>[],ticketId:string,jobId:string,field:ServiceEvent[]){
  const events:CommercialEvent[]=[];
  for(const row of rows){
    const e=commercialEventOf(row),source=field[e.ticketRevision-1];
    if(!source||e.ticketSha256!==source.sha256||source.ticketId!==ticketId||e.jobId!==jobId||
      e.revision!==events.length+1||e.previousSha256!==(events.at(-1)?.sha256??null))return integrity();
    events.push(e);
  }
  return events;
}
export async function commercialContext(c:PoolClient,jobId:string,ticketId:string){
  const status=await c.query(`SELECT 1 FROM roof_ops.service_ticket t JOIN roof_ops.job j
    ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id,j.property_id)=(t.tenant_id,t.entity_id,t.job_id,t.branch_id,t.customer_id,t.property_id)
    WHERE t.job_id=$1 AND t.id=$2`,[jobId,ticketId]);
  if(!status.rowCount)throw new ApiError('NOT_FOUND',404,'Service ticket not found on this job.');
  const field=await serviceTicketHistory(c,ticketId);
  const fieldHead=field.at(-1);
  if(!fieldHead||fieldHead.jobId!==jobId||field[0]!.kind!=='intake')return integrity();
  const events=await commercialHistory(c,ticketId,jobId,field),head=events.at(-1);
  const metadata={ticketRevision:fieldHead.revision,ticketSha256:fieldHead.sha256,revision:head?.revision??0,latestSha256:head?.sha256??null};
  const combined:CommercialSource[]=[...field,...events];
  return {field,events,combined,metadata};
}

export type CommercialCommand={expectedRevision:number;expectedSha256:string|null;expectedTicketRevision:number;expectedTicketSha256:string;values:unknown};
export function commercialForm(kind:string){
  const form=commercialForms.find(f=>f.kind===kind);
  if(!form)throw new ApiError('NOT_FOUND',404,'Service commercial action not found.');
  return form;
}

export async function recordCommercial(c:PoolClient,ctx:RequestContext,job:{id:string;state:string},ticketId:string,form:CommercialForm,
  command:CommercialCommand,key:string){
  const createdAt=new Date().toISOString(),values=normalize(form,command.values,createdAt.slice(0,10));
  const requestHash=proposalHash({jobId:job.id,ticketId,kind:form.kind,...command,values});
  const prior=(await c.query('SELECT * FROM roof_ops.service_commercial_event WHERE actor=$1 AND request_key=$2',[ctx.subject,key])).rows[0];
  if(prior){
    if(prior.ticket_id!==ticketId||prior.job_id!==job.id||prior.request_sha256!==requestHash)
      throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This request was used for a different service commercial operation.');
    return {event:commercialEventOf(prior),replayed:true};
  }
  if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot record service commercial entries.');
  const {metadata:m,combined}=await commercialContext(c,job.id,ticketId);
  if(command.expectedRevision!==m.revision||command.expectedSha256!==m.latestSha256||
    command.expectedTicketRevision!==m.ticketRevision||command.expectedTicketSha256!==m.ticketSha256)
    throw new ApiError('REVISION_CONFLICT',409,'The field or commercial history changed. Refresh and review both before saving.');
  if(!prerequisites(form,combined))throw new ApiError('REVISION_CONFLICT',409,'Required source records are missing for this action.');
  validateCommercial(form,values,combined,ctx.subject);
  if(form.kind==='invoice_observed')await ensureUniqueInvoiceLine(c,ctx,String(values.system),String(values.invoiceRef));
  if(form.kind==='credit_observed'){
    const invoice=combined.find(e=>e.id===values.invoice)!;
    await ensureUniqueCreditLine(c,ctx,String(invoice.values.system),String(values.creditRef));
  }
  const amountCents=form.amount?.(values,combined,ctx.subject),summary=form.summarize?.(values,combined,ctx.subject);
  if(amountCents!==undefined&&!/^(?:0|-?[1-9]\d*)$/.test(amountCents))return integrity();
  const entry={id:randomUUID(),jobId:job.id,ticketId,kind:form.kind,actor:ctx.subject,createdAt,revision:m.revision+1,
    previousSha256:m.latestSha256,ticketRevision:m.ticketRevision,ticketSha256:m.ticketSha256,values,
    ...(amountCents===undefined?{}:{amountCents}),...(summary?{summary}:{})};
  const sha256=proposalHash(entry);
  await c.query(`INSERT INTO roof_ops.service_commercial_event (tenant_id,entity_id,id,ticket_id,job_id,revision,previous_revision,previous_sha256,
    ticket_revision,ticket_sha256,actor,kind,event,sha256,request_key,request_sha256) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [ctx.tenantId,ctx.entityId,entry.id,ticketId,job.id,entry.revision,m.revision||null,m.latestSha256,m.ticketRevision,m.ticketSha256,
     ctx.subject,form.kind,entry,sha256,key,requestHash]);
  return {event:{...entry,sha256},replayed:false};
}
