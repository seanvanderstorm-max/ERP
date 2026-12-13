import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {linkedTicketSummary} from './ticket-link.js';
import {normalize} from '../service-tickets/forms.js';
import {canRecord,checkSectionFields,type SectionEvent,type SectionForm} from './forms.js';

export type Row=Record<string,any>;
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('ROOF_SECTION_INTEGRITY',503,'Roof section history could not be verified.');};
export function sectionEvent(row:Row):SectionEvent{
  const e=row?.event;
  if(!e||proposalHash(e)!==row.sha256||e.id!==row.id||e.sectionId!==row.section_id||e.jobId!==row.job_id||
    e.kind!==row.kind||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    !e.values||typeof e.values!=='object'||Array.isArray(e.values))return corrupt();
  return {...e,sha256:row.sha256};
}
function projection(atRevision=false){
  return `SELECT s.*, to_jsonb(i) AS intake, to_jsonb(h) AS head FROM roof_ops.roof_section s
    JOIN roof_ops.roof_section_event i ON (i.tenant_id,i.entity_id,i.section_id,i.revision)=(s.tenant_id,s.entity_id,s.id,1)
    JOIN LATERAL (SELECT * FROM roof_ops.roof_section_event e WHERE (e.tenant_id,e.entity_id,e.section_id)=(s.tenant_id,s.entity_id,s.id)
      ${atRevision?'AND e.revision=$5':''} ORDER BY e.revision DESC LIMIT 1) h ON true
    WHERE s.branch_id=$1 AND s.customer_id=$2 AND s.property_id=$3`;
}
const scope=(job:Row)=>[job.branch_id,job.customer_id,job.property_id];
function sectionOf(row:Row){
  const intake=sectionEvent(row.intake),current=sectionEvent(row.head);
  if(intake.sectionId!==row.id||intake.jobId!==row.origin_job_id||intake.revision!==1||intake.kind!=='register'||
    intake.values.name!==row.name||current.sectionId!==row.id||current.revision<1)return corrupt();
  return {id:row.id,number:row.number,propertyId:row.property_id,branchId:row.branch_id,customerId:row.customer_id,
    originJobId:row.origin_job_id,name:row.name,location:intake.values.location,roofSystem:intake.values.roofSystem,
    revision:current.revision,latestSha256:current.sha256,intake,current};
}
export async function getSection(c:PoolClient,job:Row,sectionId:string,revision?:number){
  const args=[...scope(job),sectionId,...(revision?[revision]:[])];
  const result=await c.query(projection(!!revision)+' AND s.id=$4',args);
  if(!result.rowCount)throw new ApiError('NOT_FOUND',404,'Roof section not found on this property and branch.');
  return sectionOf(result.rows[0]);
}
export async function listSections(c:PoolClient,job:Row,before:number|null,limit:number){
  const {rows}=await c.query(projection()+' AND ($4::int IS NULL OR s.number<$4) ORDER BY s.number DESC LIMIT $5',[...scope(job),before,limit+1]);
  const items=rows.slice(0,limit).map(sectionOf);
  return {items,nextBeforeNumber:rows.length>limit?items.at(-1)!.number:null};
}
export async function sectionHistory(c:PoolClient,sectionId:string){
  const {rows}=await c.query('SELECT * FROM roof_ops.roof_section_event WHERE section_id=$1 ORDER BY revision',[sectionId]);
  return verifiedSectionHistory(sectionId,rows);
}
export function verifiedSectionHistory(sectionId:string,rows:Row[]){
  const events:SectionEvent[]=[];
  for(const row of rows){
    const event=sectionEvent(row);
    if(event.sectionId!==sectionId||event.revision!==events.length+1||event.previousSha256!==(events.at(-1)?.sha256??null))return corrupt();
    events.push(event);
  }
  return events;
}
export async function recordSection(c:PoolClient,ctx:RequestContext,job:Row,sectionId:string|null,form:SectionForm,command:Row,key:string){
  const now=new Date().toISOString(),values=normalize(form,command.values,now.slice(0,10));
  const requestSha=proposalHash({jobId:job.id,sectionId,kind:form.kind,...command,values});
  const prior=(await c.query('SELECT * FROM roof_ops.roof_section_event WHERE actor=$1 AND request_key=$2',[ctx.subject,key])).rows[0];
  if(prior){
    if(prior.request_sha256!==requestSha||prior.job_id!==job.id||(sectionId&&prior.section_id!==sectionId))
      throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This request key was used for different work.');
    const event=sectionEvent(prior),section=await getSection(c,job,event.sectionId,event.revision);
    if(section.latestSha256!==event.sha256)return corrupt();
    return {section,event,replayed:true};
  }
  if(job.state==='archived')return conflict('Archived jobs cannot record roof section work.');
  let events:SectionEvent[]=[];
  const id=sectionId??randomUUID();
  if(!sectionId){
    if(job.revision!==command.jobRevision)return conflict('The job changed. Review the job before registering a roof section.');
    const duplicate=await c.query('SELECT 1 FROM roof_ops.roof_section WHERE branch_id=$1 AND customer_id=$2 AND property_id=$3 AND lower(btrim(name))=lower($4)',
      [...scope(job),values.name]);
    if(duplicate.rowCount)throw new ApiError('SECTION_NAME_IN_USE',409,'A roof section on this property already uses that name.');
    // All related job writes share the scheduler lock held by jobFor.
    await c.query(`INSERT INTO roof_ops.roof_section(tenant_id,entity_id,id,branch_id,customer_id,property_id,origin_job_id,name,number)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,coalesce(max(number),0)+1 FROM roof_ops.roof_section WHERE branch_id=$4 AND customer_id=$5 AND property_id=$6`,
      [ctx.tenantId,ctx.entityId,id,...scope(job),job.id,values.name]);
  }else{
    const current=await getSection(c,job,id);
    if(current.revision!==command.expectedRevision||current.latestSha256!==command.expectedSha256)return conflict('This section changed. Review its latest entry.');
    events=await sectionHistory(c,id);
    if(!canRecord(form,events))return conflict('This action is unavailable for the current section history.');
  }
  checkSectionFields(form,values,events);
  const previous=events.at(-1),summary=form.kind==='service_link'
    ?await linkedTicketSummary(c,job,id,String(values.ticket)):form.summarize?.(values,events);
  const entry={id:randomUUID(),sectionId:id,jobId:job.id,kind:form.kind,revision:(previous?.revision??0)+1,
    previousSha256:previous?.sha256??null,values,actor:ctx.subject,createdAt:now,...(summary?{summary}:{})};
  const sha256=proposalHash(entry);
  await c.query(`INSERT INTO roof_ops.roof_section_event(tenant_id,entity_id,section_id,id,job_id,branch_id,customer_id,property_id,
    revision,previous_revision,previous_sha256,actor,kind,event,sha256,request_key,request_sha256)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [ctx.tenantId,ctx.entityId,id,entry.id,job.id,...scope(job),entry.revision,previous?.revision??null,entry.previousSha256,
      ctx.subject,form.kind,entry,sha256,key,requestSha]);
  return {section:await getSection(c,job,id),event:{...entry,sha256},replayed:false};
}
