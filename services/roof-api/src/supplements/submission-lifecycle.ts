import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay,isoDate,packageSubmissionById} from './package-submissions.js';
import {supplementMember,supplementRow} from './service.js';

type V=Record<string,any>;
type Action='withdraw'|'reinstate'|'correct_withdrawal';
const table='roof_ops.supplement_submission_lifecycle';
const select=`SELECT e.*,s.event AS original,s.event_sha256 AS original_sha,p.event AS prior_event,p.event_sha256 AS prior_sha
  FROM ${table} e JOIN roof_ops.supplement_package_submission s ON (s.tenant_id,s.entity_id,s.id)=(e.tenant_id,e.entity_id,e.submission_id)
  LEFT JOIN ${table} p ON (p.tenant_id,p.entity_id,p.submission_id,p.revision)=(e.tenant_id,e.entity_id,e.submission_id,e.previous_revision)`;
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('SUBMISSION_LIFECYCLE_INTEGRITY',503,'The retained submission status could not be verified.');};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function idOf(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))return invalid('Select a valid record.');return v.toLowerCase();}
function parse(p:V){
  exact(p,['expectedRevision','expectedSha256','submissionSha256','action','observedDate','sourceReference','reason']);
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null:!sha(p.expectedSha256))||!sha(p.submissionSha256)||
    !['withdraw','reinstate','correct_withdrawal'].includes(p.action)||typeof p.sourceReference!=='string'||!p.sourceReference.trim()||
    p.sourceReference.length>200||/[\x00-\x1f\x7f]/.test(p.sourceReference)||typeof p.reason!=='string'||!p.reason.trim()||
    p.reason.length>1000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(p.reason))
    return invalid('Choose a status action and provide its documented source and reason.');
  return {expectedRevision:p.expectedRevision,expectedSha256:p.expectedSha256,submissionSha256:p.submissionSha256,action:p.action as Action,
    observedDate:isoDate(p.observedDate),sourceReference:p.sourceReference.trim(),reason:p.reason.trim()};
}
export function validateLifecycleDay(action:Action,observedDate:string,submittedDate:string,priorDate:string|null,recordedAt:string,timeZone:string):void{
  const day=isoDate(observedDate);
  if(day<isoDate(submittedDate)||day>calendarDay(recordedAt,timeZone))invalid('Use a date from submission through today in the reporting time zone.');
  if(action!=='correct_withdrawal'&&priorDate!==null&&day<isoDate(priorDate))invalid('A withdrawal or reinstatement cannot predate the previous status event.');
}
function transition(action:Action,previousStatus:string){
  if(action==='withdraw'){
    if(previousStatus!=='active')return conflict('Only an active submission can be withdrawn.');
    return 'withdrawn';
  }
  if(previousStatus!=='withdrawn')return conflict('Only a withdrawn submission can be restored to active status.');
  return 'active';
}
function checked(row:V):V{
  const e=row.event,s=row.original,p=row.prior_event;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.supplementId!==row.supplement_id||e.claimId!==row.claim_id||
    e.jobId!==row.job_id||e.branchId!==row.branch_id||e.submissionId!==row.submission_id||e.submissionSha256!==row.submission_sha256||
    e.submissionSha256!==row.original_sha||proposalHash(s)!==row.original_sha||s.id!==e.submissionId||s.revision!==row.submission_revision||
    s.supplementId!==e.supplementId||s.claimId!==e.claimId||s.jobId!==e.jobId||s.branchId!==e.branchId||s.timeZone!==e.timeZone||
    e.action!==row.action||e.status!==row.status||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||e.previousSha256!==row.prior_sha||
    e.previousStatus!==(p?.status??'active')||e.revision!==(p?.revision??0)+1||
    (p&&(proposalHash(p)!==row.prior_sha||p.submissionId!==e.submissionId)))return corrupt();
  try{
    const cmd=parse({expectedRevision:e.revision-1,expectedSha256:e.previousSha256,submissionSha256:e.submissionSha256,action:e.action,
      observedDate:e.observedDate,sourceReference:e.sourceReference,reason:e.reason});
    validateLifecycleDay(cmd.action,cmd.observedDate,s.submittedDate,p?.observedDate??null,e.createdAt,s.timeZone);
    if(cmd.sourceReference!==e.sourceReference||cmd.reason!==e.reason||transition(cmd.action,e.previousStatus)!==e.status||
      proposalHash({supplementId:e.supplementId,submissionId:e.submissionId,...cmd})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function latestLifecycle(c:PoolClient,submissionId:string){
  const row=(await c.query(select+' WHERE e.submission_id=$1 ORDER BY e.revision DESC LIMIT 1',[submissionId])).rows[0];
  return row?checked(row):null;
}
export async function lifecycleByIds(c:PoolClient,ids:string[]){
  const {rows}=await c.query(select+' WHERE e.id=ANY($1::uuid[])',[ids]);
  return new Map(rows.map(r=>[r.id,checked(r)]));
}
export async function lifecycleManifest(c:PoolClient,branches:readonly string[],submissions:{event:V}[],claimId?:string){
  const {rows}=await c.query(select+' WHERE e.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR e.claim_id=$2) ORDER BY e.submission_id,e.revision',[branches,claimId??null]);
  const originals=new Map(submissions.map(x=>[x.event.id,x.event.sha256])),heads=new Map<string,V>();
  return rows.map(row=>{
    const event=checked(row),prior=heads.get(event.submissionId);
    if(originals.get(event.submissionId)!==event.submissionSha256||event.revision!==(prior?.revision??0)+1||event.previousSha256!==(prior?.sha256??null)||
      event.previousStatus!==(prior?.status??'active'))return corrupt();
    heads.set(event.submissionId,event);return {event,requestKey:row.request_key,requestSha256:row.request_sha256};
  });
}
export function registerLifecycle(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/supplements/:id/package-submissions/:submissionId/lifecycle',opts={preHandler:guard};
  for(const history of [false,true])app.get(path+(history?'/history':''),opts,async(request,reply)=>{
    const params=request.params as V,id=idOf(params.id),submissionId=idOf(params.submissionId),ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>!history||k!=='beforeRevision')||q.beforeRevision!==undefined&&
      (typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid status history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:read',false);await supplementRow(c,now,id,'supplements:read',false);
      const s=await packageSubmissionById(c,id,submissionId);
      if(history){
        const {rows}=await c.query(select+' WHERE e.submission_id=$1 AND ($2::int IS NULL OR e.revision<$2) ORDER BY e.revision DESC LIMIT 26',[submissionId,q.beforeRevision??null]);
        const items=rows.slice(0,25).map(checked);return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
      }
      const latest=await latestLifecycle(c,submissionId);
      return {supplementId:id,submissionId,submissionSha256:s.sha256,submittedDate:s.submittedDate,timeZone:s.timeZone,status:latest?.status??'active',
        revision:latest?.revision??0,latest};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const params=request.params as V,id=idOf(params.id),submissionId=idOf(params.submissionId),ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const cmd=parse(request.body as V),digest=proposalHash({supplementId:id,submissionId,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await supplementRow(c,now,id,'supplements:write'),s=await packageSubmissionById(c,id,submissionId);
      const duplicate=(await c.query(select+' WHERE e.actor=$1 AND e.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.submission_id!==submissionId||duplicate.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:checked(duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept new submission status observations.');
      const prior=await latestLifecycle(c,submissionId);
      if(s.sha256!==cmd.submissionSha256||cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))
        return conflict('The submission status changed. Refresh before saving the observation.');
      const previousStatus=prior?.status??'active',status=transition(cmd.action,previousStatus),createdAt=new Date().toISOString();
      validateLifecycleDay(cmd.action,cmd.observedDate,s.submittedDate,prior?.observedDate??null,createdAt,s.timeZone);
      const event={id:randomUUID(),claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,supplementId:id,submissionId,submissionSha256:s.sha256,
        revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,action:cmd.action,previousStatus,status,
        observedDate:cmd.observedDate,timeZone:s.timeZone,sourceReference:cmd.sourceReference,reason:cmd.reason,actor:now.subject,createdAt};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,supplement_id,claim_id,job_id,branch_id,submission_id,submission_revision,submission_sha256,revision,
        id,actor,previous_revision,previous_sha256,action,status,event,event_sha256,request_key,request_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,[now.tenantId,now.entityId,id,r.claimId,r.jobId,r.branchId,
        submissionId,s.revision,s.sha256,event.revision,event.id,event.actor,prior?.revision??null,event.previousSha256,event.action,status,event,hash,key,digest]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
