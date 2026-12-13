import {checkLaborAllocation} from './labor-allocation.js';
import {checkTripAllocation} from './trip-allocation.js';
import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {available,checkHistory,normalize,publicForm,serviceForms,type ServiceEvent} from './forms.js';
import {serviceWorkOrder} from './work-order.js';

type Row=Record<string,any>;
type Params={jobId:string;ticketId?:string;kind?:string};
const missing=():never=>{throw new ApiError('NOT_FOUND',404,'Service ticket or job not found.');};
const corrupt=():never=>{throw new ApiError('SERVICE_TICKET_INTEGRITY',503,'Service ticket history could not be verified.');};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=2147483647;

function id(v:unknown){
  if(typeof v!=='string'||!uuidPattern.test(v))return invalid('Select a valid record.');
  return v.toLowerCase();
}
function keys(input:unknown,allowed:string[],requireAll=false){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k))||
    (requireAll&&allowed.some(k=>!Object.hasOwn(input,k))))return invalid('Unexpected or missing service ticket fields.');
  return input as Row;
}
function page(q:unknown,name:string){
  const values=keys(q,[name,'limit']);
  function integer(v:unknown,max:number){
    if(typeof v!=='string'||!(/^[1-9]\d{0,9}$/).test(v)||Number(v)>max)return invalid('Invalid service ticket page.');
    return Number(v);
  }
  return {before:values[name]===undefined?null:integer(values[name],2147483647),limit:values.limit===undefined?25:integer(values.limit,100)};
}
function formByKind(kind:string){
  const result=serviceForms.find(f=>f.kind===kind);
  if(!result)return missing();
  return result;
}

export async function jobFor(c:PoolClient,ctx:RequestContext,jobId:string,write:boolean,address=false,writeGrant='jobs:update'){
  const grant=write?writeGrant:'jobs:read';
  requireGrant(ctx,'jobs:read');requireGrant(ctx,grant);
  if(address)requireGrant(ctx,'properties:read');
  const sql=write?'SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3':
    'SELECT * FROM roof_ops.identity_member WHERE id=$1 AND tenant_id=$2 AND entity_id=$3 AND disabled_at IS NULL';
  const member=(await c.query(sql,[id(ctx.subject),ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!member.grants.includes('jobs:read')||!member.grants.includes(grant)||(address&&!member.grants.includes('properties:read')))
    throw new ApiError('FORBIDDEN',403,address?'Current job and service address access required.':'Current job access required.');
  const branches=ctx.branchIds.filter(b=>member.branch_ids.includes(b));
  if(write)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
  const query='SELECT id,number,branch_id,customer_id,property_id,state,revision FROM roof_ops.job WHERE id=$1 AND branch_id=ANY($2::uuid[])';
  const job=(await c.query(query,[jobId,branches])).rows[0];
  if(!job)return missing();
  const active=await c.query(write?'SELECT id FROM roof_ops.lock_billing_branch($1)':'SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[job.branch_id]);
  if(!active.rowCount)return missing();
  if(!write)return job;
  const locked=(await c.query(query+' FOR UPDATE',[jobId,branches])).rows[0];
  if(!locked||locked.branch_id!==job.branch_id)return missing();
  return locked;
}

export function eventOf(row:Row):ServiceEvent{
  const e=row?.event;
  if(!e||proposalHash(e)!==row.sha256||e.id!==row.id||e.ticketId!==row.ticket_id||e.jobId!==row.job_id||
    e.kind!==row.kind||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    !['open','closed'].includes(e.status)||!positive(e.revision)||!e.values||typeof e.values!=='object'||Array.isArray(e.values)||
    (e.revision===1)!==(e.kind==='intake'))return corrupt();
  return {...e,sha256:row.sha256};
}
function tickets(atRevision=false){
  return `SELECT t.*,to_jsonb(i) AS intake_event,to_jsonb(h) AS head_event,to_jsonb(p) AS triage_event FROM roof_ops.service_ticket t
  LEFT JOIN roof_ops.service_ticket_event i ON (i.tenant_id,i.entity_id,i.ticket_id,i.revision)=(t.tenant_id,t.entity_id,t.id,1)
  LEFT JOIN LATERAL (SELECT * FROM roof_ops.service_ticket_event e WHERE (e.tenant_id,e.entity_id,e.ticket_id)=(t.tenant_id,t.entity_id,t.id)
    ${atRevision?'AND e.revision=$3':''} ORDER BY e.revision DESC LIMIT 1) h ON true
  LEFT JOIN LATERAL (SELECT * FROM roof_ops.service_ticket_event e WHERE (e.tenant_id,e.entity_id,e.ticket_id)=(t.tenant_id,t.entity_id,t.id)
    AND e.kind='triage' AND e.revision<=h.revision ORDER BY e.revision DESC LIMIT 1) p ON true`;
}
function ticketOf(raw:Row,job:Row){
  const intake=eventOf(raw.intake_event),current=eventOf(raw.head_event);
  const triage=raw.triage_event?eventOf(raw.triage_event):null;
  if(raw.job_id!==job.id||raw.branch_id!==job.branch_id||raw.customer_id!==job.customer_id||raw.property_id!==job.property_id||
    raw.job_revision>job.revision||intake.ticketId!==raw.id||intake.jobId!==job.id||intake.revision!==1||current.ticketId!==raw.id||current.jobId!==job.id||
    (triage&&(triage.kind!=='triage'||triage.ticketId!==raw.id||triage.jobId!==job.id||triage.revision>current.revision)))return corrupt();
  const priority=(triage??intake).values.priority;
  const effectivePriority=typeof priority==='string'?priority.toLowerCase():null;
  if(effectivePriority!=='routine'&&effectivePriority!=='urgent')return corrupt();
  return {id:raw.id,number:raw.number,jobId:job.id,branchId:raw.branch_id,customerId:raw.customer_id,propertyId:raw.property_id,jobRevision:raw.job_revision,
    revision:current.revision,latestSha256:current.sha256,status:current.status,effectivePriority,intake,current} as const;
}
async function one(c:PoolClient,job:Row,ticketId:string,revision?:number){
  const atRevision=revision!==undefined;
  const r=(await c.query(tickets(atRevision)+' WHERE t.job_id=$1 AND t.id=$2',atRevision?[job.id,ticketId,revision]:[job.id,ticketId])).rows[0];
  if(!r)return missing();
  return r;
}
async function history(c:PoolClient,ticketId:string){
  const rows=(await c.query('SELECT * FROM roof_ops.service_ticket_event WHERE ticket_id=$1 ORDER BY revision',[ticketId])).rows;
  return verifiedTicketHistory(ticketId,rows);
}
export function verifiedTicketHistory(ticketId:string,rows:Row[]){
  const events:ServiceEvent[]=[];
  for(const row of rows){
    const e=eventOf(row);
    if(e.ticketId!==ticketId||e.revision!==events.length+1||e.previousSha256!==(events.at(-1)?.sha256??null))return corrupt();
    events.push(e);
  }
  return events;
}

export {history as serviceTicketHistory};

export function registerServiceTickets(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const base='/v1/jobs/:jobId/service-tickets',opts={preHandler:guard};
  const read=<T,>(req:FastifyRequest,fn:(c:PoolClient,job:Row,p:Params)=>Promise<T>,address=false)=>{
    const p=req.params as Params,ctx=context(req);
    return withScope(pool,ctx,async c=>fn(c,await jobFor(c,ctx,id(p.jobId),false,address),p),true);
  };
  app.get(base,opts,async(req,reply)=>{
    const {before,limit}=page(req.query,'beforeNumber');
    const result=await read(req,async(c,job)=>{
      const {rows}=await c.query(tickets()+' WHERE t.job_id=$1 AND ($2::int IS NULL OR t.number<$2) ORDER BY t.number DESC LIMIT $3',[job.id,before,limit+1]);
      const items=rows.slice(0,limit).map(r=>ticketOf(r,job));
      return {items,nextBeforeNumber:rows.length>limit?items.at(-1)!.number:null,forms:serviceForms.map(publicForm)};
    });
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(base+'/forms/:kind',opts,async(req,reply)=>{
    keys(req.query,[]);
    const result=await read(req,async(_c,_job,p)=>({form:publicForm(formByKind(p.kind!))}));
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(base+'/:ticketId',opts,async(req,reply)=>{
    keys(req.query,[]);
    const result=await read(req,async(c,job,p)=>{
      const ticket=ticketOf(await one(c,job,id(p.ticketId)),job),events=await history(c,ticket.id);
      return {ticket,forms:serviceForms.filter(f=>f.kind==='intake'||available(f,ticket.status,events)).map(publicForm),allForms:serviceForms.map(publicForm)};
    });
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(base+'/:ticketId/work-order',opts,async(req,reply)=>{
    const q=keys(req.query,['expectedSha256']);
    if(q.expectedSha256!==undefined&&(typeof q.expectedSha256!=='string'||!/^[a-f0-9]{64}$/.test(q.expectedSha256)))return invalid('Invalid work order checksum.');
    const result=await read(req,async(c,job,p)=>{
      const ticket=ticketOf(await one(c,job,id(p.ticketId)),job);
      if(job.state==='archived'||ticket.status!=='open')throw new ApiError('WORK_ORDER_UNAVAILABLE',409,'Crew work orders require an open ticket on an active job.');
      const address=(await c.query(`SELECT id,revision,address_line1,city,state_code,postal_code FROM roof_ops.property
        WHERE id=$1 AND customer_id=$2`,[ticket.propertyId,ticket.customerId])).rows[0];
      if(!address)return corrupt();
      const output=serviceWorkOrder(ticket,job.number,job.revision,address,await history(c,ticket.id));
      if(q.expectedSha256!==undefined&&q.expectedSha256!==output.sha256)
        throw new ApiError('WORK_ORDER_CHANGED',409,'The work order changed. Review a fresh copy before printing.');
      return output;
    },true);
    return reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').send(result);
  });
  app.get(base+'/:ticketId/history',opts,async(req,reply)=>{
    const {before,limit}=page(req.query,'beforeRevision');
    const result=await read(req,async(c,job,p)=>{
      const ticket=ticketOf(await one(c,job,id(p.ticketId)),job);
      const {rows}=await c.query('SELECT * FROM roof_ops.service_ticket_event WHERE ticket_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT $3',[ticket.id,before,limit+1]);
      const items=rows.slice(0,limit).map(eventOf);
      return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};
    });
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const create of [true,false])app.post(create?base:base+'/:ticketId/observations/:kind',opts,async(req,reply)=>{
    keys(req.query,[]);
    const p=req.params as Params,ctx=context(req),jobId=id(p.jobId),ticketId=create?null:id(p.ticketId);
    const command=keys(req.body,create?['jobRevision','values']:['expectedRevision','expectedSha256','values'],true);
    const requestKey=req.headers['idempotency-key'];
    if(typeof requestKey!=='string'||!/^[\x21-\x7e]{1,180}$/.test(requestKey)||!positive(create?command.jobRevision:command.expectedRevision)||
      (!create&&(typeof command.expectedSha256!=='string'||!/^[a-f0-9]{64}$/.test(command.expectedSha256))))return invalid('Supply the current revision and an Idempotency-Key.');
    const result=await withScope(pool,ctx,async c=>{
      const job=await jobFor(c,ctx,jobId,true),form=formByKind(create?'intake':p.kind!);
      if(!create&&form.kind==='intake')return invalid('Create a new ticket to record intake.');
      const createdAt=new Date().toISOString(),values=normalize(form,command.values,createdAt.slice(0,10));
      const requestHash=proposalHash({jobId,ticketId,kind:form.kind,...command,values});
      const prior=(await c.query('SELECT * FROM roof_ops.service_ticket_event WHERE actor=$1 AND request_key=$2',[ctx.subject,requestKey])).rows[0];
      if(prior){
        if(prior.request_sha256!==requestHash||prior.job_id!==jobId||(!create&&prior.ticket_id!==ticketId))
          throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This request key was used for another operation.');
        const event=eventOf(prior),ticket=ticketOf(await one(c,job,event.ticketId,event.revision),job);
        if(ticket.latestSha256!==event.sha256)return corrupt();
        return {ticket,event,replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept service ticket entries.');
      const recordId=ticketId??randomUUID();
      let previous:ServiceEvent[]=[];
      if(create){
        if(job.revision!==command.jobRevision)return conflict('The job changed. Review the job before creating a ticket.');
      }else{
        const current=ticketOf(await one(c,job,recordId),job);
        if(current.revision!==command.expectedRevision||current.latestSha256!==command.expectedSha256)return conflict('The service ticket changed. Review its latest entry.');
        previous=await history(c,recordId);
        if(!available(form,current.status,previous))return conflict('This action is unavailable at the current ticket status or workflow step.');
      }
      checkHistory(form,values,previous);
      if(form.kind==='labor_time')await checkLaborAllocation(c,ctx,recordId,values);
      if(form.kind==='service_trip')await checkTripAllocation(c,ctx,recordId,values);
      if(create){
        await c.query(`INSERT INTO roof_ops.service_ticket(tenant_id,entity_id,id,job_id,branch_id,customer_id,property_id,job_revision,number)
          SELECT $1,$2,$3,$4,$5,$6,$7,$8,coalesce(max(number),0)+1 FROM roof_ops.service_ticket WHERE job_id=$4`,
          [ctx.tenantId,ctx.entityId,recordId,job.id,job.branch_id,job.customer_id,job.property_id,job.revision]);
      }
      const head=previous.at(-1),summary=form.summarize?.(values,previous);
      const entry={id:randomUUID(),ticketId:recordId,jobId,kind:form.kind,revision:(head?.revision??0)+1,previousSha256:head?.sha256??null,
        values,actor:ctx.subject,createdAt,status:form.toStatus??head?.status??'open',...(summary?{summary}:{})};
      const sha256=proposalHash(entry);
      await c.query(`INSERT INTO roof_ops.service_ticket_event(tenant_id,entity_id,id,ticket_id,job_id,revision,previous_revision,previous_sha256,
        actor,kind,event,sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [ctx.tenantId,ctx.entityId,entry.id,recordId,jobId,entry.revision,head?.revision??null,entry.previousSha256,ctx.subject,form.kind,entry,sha256,requestKey,requestHash]);
      return {ticket:ticketOf(await one(c,job,recordId),job),event:{...entry,sha256},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
