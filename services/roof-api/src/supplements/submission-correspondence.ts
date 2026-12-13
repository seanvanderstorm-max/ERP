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
const table='roof_ops.supplement_submission_correspondence';
const select=`SELECT e.*,e.observed_date::text AS observed_day,e.due_date::text AS due_day,s.event AS submission,s.event_sha256 AS submission_sha,
  r.event AS target,r.event_sha256 AS target_sha FROM ${table} e
  JOIN roof_ops.supplement_package_submission s ON (s.tenant_id,s.entity_id,s.id)=(e.tenant_id,e.entity_id,e.submission_id)
  LEFT JOIN ${table} r ON (r.tenant_id,r.entity_id,r.submission_id,r.id)=(e.tenant_id,e.entity_id,e.submission_id,e.target_request_id)`;
export const openRequestPredicate=`e.kind='information_request' AND NOT EXISTS(SELECT 1 FROM ${table} reply WHERE
  (reply.tenant_id,reply.entity_id,reply.submission_id,reply.target_request_id)=(e.tenant_id,e.entity_id,e.submission_id,e.id))`;
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('CORRESPONDENCE_INTEGRITY',503,'The submission correspondence could not be verified.');};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function idOf(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))return invalid('Select a valid record.');return v.toLowerCase();}
function text(v:unknown,max:number,multiline=false){
  const controls=multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/:/[\x00-\x1f\x7f]/;
  if(typeof v!=='string'||!v.trim()||v.length>max||controls.test(v))return invalid('Enter a valid source reference and correspondence note.');
  return v.trim();
}
function parse(p:V){
  exact(p,['expectedRevision','expectedSha256','submissionSha256','kind','observedDate','sourceReference','note','dueDate','requestId']);
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null:!sha(p.expectedSha256))||!sha(p.submissionSha256)||
    !['acknowledgment','information_request','reply'].includes(p.kind)||(p.kind!=='information_request'&&p.dueDate!==null)||
    (p.kind!=='reply'&&p.requestId!==null))return invalid('Use the correct correspondence type and current register revision.');
  const observedDate=isoDate(p.observedDate),dueDate=p.dueDate===null?null:isoDate(p.dueDate),requestId=p.kind==='reply'?idOf(p.requestId):null;
  if(dueDate!==null&&dueDate<observedDate)return invalid('A request due date must be on or after its observed date.');
  return {expectedRevision:p.expectedRevision,expectedSha256:p.expectedSha256,submissionSha256:p.submissionSha256,
    kind:p.kind,observedDate,sourceReference:text(p.sourceReference,200),note:text(p.note,2000,true),dueDate,requestId};
}
function validateDates(observed:string,submission:V,request:V|null,createdAt:string){
  if(observed<submission.submittedDate||observed>calendarDay(createdAt,submission.timeZone)||request&&observed<request.observedDate)
    return invalid('Use a correspondence date on or after submission and any cited request, through today in the reporting time zone.');
}
function checked(row:V):V{
  const e=row.event,s=row.submission,r=row.target;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.claimId!==row.claim_id||e.jobId!==row.job_id||
    e.branchId!==row.branch_id||e.supplementId!==row.supplement_id||e.submissionId!==row.submission_id||e.submissionSha256!==row.submission_sha256||
    e.previousSha256!==row.previous_sha256||e.revision!==row.revision||e.kind!==row.kind||e.observedDate!==row.observed_day||e.dueDate!==row.due_day||
    e.requestId!==row.target_request_id||e.requestSha256!==row.target_request_sha256||e.requestSha256!==row.target_sha||row.submission_sha!==e.submissionSha256||
    proposalHash(s)!==row.submission_sha||s.id!==e.submissionId||s.revision!==row.submission_revision||s.timeZone!==e.timeZone||
    s.supplementId!==e.supplementId||s.jobId!==e.jobId||s.claimId!==e.claimId||s.branchId!==e.branchId)return corrupt();
  if(e.kind==='reply'){
    if(!r||proposalHash(r)!==e.requestSha256||r.id!==e.requestId||r.revision>=e.revision||r.revision!==e.requestRevision||
      r.sourceReference!==e.requestReference||r.kind!=='information_request'||r.submissionId!==e.submissionId)return corrupt();
  }else if(r!==null||e.requestId!==null||e.requestSha256!==null||e.requestReference!==null||e.requestRevision!==null)return corrupt();
  try{
    const input=parse({expectedRevision:e.revision-1,expectedSha256:e.previousSha256,submissionSha256:e.submissionSha256,
      kind:e.kind,observedDate:e.observedDate,sourceReference:e.sourceReference,note:e.note,dueDate:e.dueDate,requestId:e.requestId});
    validateDates(e.observedDate,s,r,e.createdAt);
    if(input.note!==e.note||input.sourceReference!==e.sourceReference||
      proposalHash({supplementId:e.supplementId,submissionId:e.submissionId,...input})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function correspondenceManifest(c:PoolClient,branches:readonly string[],submissions:{event:V}[],claimId?:string){
  const {rows}=await c.query(select+' WHERE e.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR e.claim_id=$2) ORDER BY e.submission_id,e.revision',[branches,claimId??null]);
  const originals=new Map(submissions.map(x=>[x.event.id,x.event.sha256])),heads=new Map<string,V>(),outstanding=new Map<string,string>();
  return rows.map(row=>{
    const event=checked(row),prior=heads.get(event.submissionId);
    if(originals.get(event.submissionId)!==event.submissionSha256||event.revision!==(prior?.revision??0)+1||event.previousSha256!==(prior?.sha256??null))return corrupt();
    if(event.kind==='information_request')outstanding.set(event.id,event.sha256);
    if(event.kind==='reply'){
      if(outstanding.get(event.requestId)!==event.requestSha256)return corrupt();
      outstanding.delete(event.requestId);
    }
    heads.set(event.submissionId,event);return {event,requestKey:row.request_key,requestSha256:row.request_sha256};
  });
}
export async function correspondenceByIds(c:PoolClient,ids:string[]){
  const {rows}=await c.query(select+' WHERE e.id=ANY($1::uuid[])',[ids]);
  return new Map(rows.map(r=>[r.id,checked(r)]));
}
async function head(c:PoolClient,submissionId:string){
  const row=(await c.query(select+' WHERE e.submission_id=$1 ORDER BY e.revision DESC LIMIT 1',[submissionId])).rows[0];
  return row?checked(row):null;
}
export function registerCorrespondence(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/supplements/:id/package-submissions/:submissionId/correspondence',opts={preHandler:guard};
  for(const suffix of ['','/history','/open-requests'])app.get(path+suffix,opts,async(request,reply)=>{
    const params=request.params as V,id=idOf(params.id),submissionId=idOf(params.submissionId),ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>!suffix||k!=='beforeRevision')||q.beforeRevision!==undefined&&
      (typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid correspondence history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:read',false);await supplementRow(c,now,id,'supplements:read',false);
      const s=await packageSubmissionById(c,id,submissionId);
      if(!suffix){
        const current=await head(c,submissionId);
        const count=(await c.query(`SELECT count(*)::integer AS n FROM ${table} e WHERE e.submission_id=$1 AND ${openRequestPredicate}`,[submissionId])).rows[0].n;
        return {supplementId:id,submissionId,submissionSha256:s.sha256,submittedDate:s.submittedDate,timeZone:s.timeZone,
          revision:current?.revision??0,latestSha256:current?.sha256??null,openCount:count};
      }
      const filter=suffix==='/open-requests'?' AND '+openRequestPredicate:'';
      const {rows}=await c.query(select+' WHERE e.submission_id=$1 AND ($2::int IS NULL OR e.revision<$2)'+filter+' ORDER BY e.revision DESC LIMIT 26',[submissionId,q.beforeRevision??null]);
      const items=rows.slice(0,25).map(checked);return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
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
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept correspondence.');
      const current=await head(c,submissionId);
      if(s.sha256!==cmd.submissionSha256||cmd.expectedRevision!==(current?.revision??0)||cmd.expectedSha256!==(current?.sha256??null))
        return conflict('The submission or correspondence changed. Refresh before recording the observation.');
      let target:V|null=null;
      if(cmd.kind==='reply'){
        const row=(await c.query(select+` WHERE e.submission_id=$1 AND e.id=$2 AND ${openRequestPredicate}`,[submissionId,cmd.requestId])).rows[0];
        if(!row)return conflict('Choose an outstanding information request from this submission.');
        target=checked(row);
      }
      const createdAt=new Date().toISOString();validateDates(cmd.observedDate,s,target,createdAt);
      const event={id:randomUUID(),supplementId:id,claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,submissionId,submissionSha256:s.sha256,
        revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,kind:cmd.kind,observedDate:cmd.observedDate,timeZone:s.timeZone,
        sourceReference:cmd.sourceReference,note:cmd.note,dueDate:cmd.dueDate,requestId:target?.id??null,requestSha256:target?.sha256??null,
        requestRevision:target?.revision??null,requestReference:target?.sourceReference??null,actor:now.subject,createdAt};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,supplement_id,claim_id,job_id,branch_id,submission_id,submission_revision,submission_sha256,revision,
        id,actor,previous_revision,previous_sha256,kind,observed_date,due_date,target_request_id,target_request_sha256,event,event_sha256,request_key,request_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,[now.tenantId,now.entityId,id,r.claimId,r.jobId,r.branchId,
        submissionId,s.revision,s.sha256,event.revision,event.id,event.actor,current?.revision??null,event.previousSha256,event.kind,event.observedDate,event.dueDate,event.requestId,
        event.requestSha256,event,hash,key,digest]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
