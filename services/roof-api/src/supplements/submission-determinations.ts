import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {packageEditionAt} from './package-editions.js';
import {calendarDay,isoDate,packageSubmissionById} from './package-submissions.js';
import {supplementMember,supplementRow} from './service.js';

type V=Record<string,any>;
const table='roof_ops.supplement_submission_determination';
const select=`SELECT e.*,s.event AS original,s.event_sha256 AS original_sha,p.event AS edition,p.event_sha256 AS edition_sha
  FROM ${table} e JOIN roof_ops.supplement_package_submission s ON (s.tenant_id,s.entity_id,s.id)=(e.tenant_id,e.entity_id,e.submission_id)
  JOIN roof_ops.supplement_package_edition p ON (p.tenant_id,p.entity_id,p.id)=(s.tenant_id,s.entity_id,s.edition_id)`;
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('DETERMINATION_INTEGRITY',503,'The retained carrier determination could not be verified.');};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const cents=(v:unknown)=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
function idOf(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))return invalid('Select a valid record.');return v.toLowerCase();}
function note(v:unknown,max:number,multiline:boolean){
  const controls=multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/:/[\x00-\x1f\x7f]/;
  if(typeof v!=='string'||!v.trim()||v.length>max||controls.test(v))return invalid('Enter the source, determination reason and any required replacement reason.');
  return v.trim();
}
function parse(p:V){
  exact(p,['expectedRevision','expectedSha256','submissionSha256','decision','approvedCents','determinationDate','sourceReference','reason','replacementReason']);
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null||p.replacementReason!==null:!sha(p.expectedSha256))||!sha(p.submissionSha256)||
    !['full_approval','partial_approval','denial'].includes(p.decision)||!cents(p.approvedCents))return invalid('Use the current determination revision, a decision and an exact approved amount in cents.');
  return {expectedRevision:p.expectedRevision,expectedSha256:p.expectedSha256,submissionSha256:p.submissionSha256,decision:p.decision,approvedCents:p.approvedCents,
    determinationDate:isoDate(p.determinationDate),sourceReference:note(p.sourceReference,200,false),reason:note(p.reason,1000,true),
    replacementReason:p.expectedRevision===0?null:note(p.replacementReason,500,true)};
}
export function validateDeterminationDay(determinationDate:string,submittedDate:string,recordedAt:string,timeZone:string):void{
  const day=isoDate(determinationDate);
  if(day<isoDate(submittedDate)||day>calendarDay(recordedAt,timeZone))
    invalid('Use a determination date from the submitted date through today in the reporting time zone.');
}
function validateDecision(cmd:V,requestedCents:string,submission:V,recordedAt:string){
  const amount=BigInt(cmd.approvedCents),request=BigInt(requestedCents);
  if(cmd.decision==='denial'&&amount!==0n||cmd.decision==='full_approval'&&amount!==request||
    cmd.decision==='partial_approval'&&(amount<=0n||amount>=request))return invalid('The approved amount must agree with the reported decision and the submitted request.');
  validateDeterminationDay(cmd.determinationDate,submission.submittedDate,recordedAt,submission.timeZone);
}
function checked(row:V):V{
  const e=row.event,s=row.original,p=row.edition;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.supplementId!==row.supplement_id||e.claimId!==row.claim_id||
    e.jobId!==row.job_id||e.branchId!==row.branch_id||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||e.submissionId!==row.submission_id||
    e.submissionSha256!==row.submission_sha256||e.submissionSha256!==row.original_sha||proposalHash(s)!==row.original_sha||s.id!==e.submissionId||
    s.revision!==row.submission_revision||s.supplementId!==e.supplementId||s.claimId!==e.claimId||s.jobId!==e.jobId||s.branchId!==e.branchId||s.timeZone!==e.timeZone||
    e.editionId!==s.editionId||e.editionRevision!==s.editionRevision||e.editionSha256!==s.editionSha256||s.editionSha256!==row.edition_sha||
    proposalHash(p)!==row.edition_sha||p.id!==e.editionId||p.revision!==e.editionRevision||p.supplementId!==e.supplementId||p.sourceSha256!==s.sourceSha256||
    proposalHash(p.report)!==s.sourceSha256||p.report.supplement.requestedCents!==e.requestedCents||e.requestedCents!==String(row.requested_cents)||
    e.approvedCents!==String(row.approved_cents)||e.decision!==row.decision)return corrupt();
  try{
    const cmd=parse({expectedRevision:e.revision-1,expectedSha256:e.previousSha256,submissionSha256:e.submissionSha256,decision:e.decision,approvedCents:e.approvedCents,
      determinationDate:e.determinationDate,sourceReference:e.sourceReference,reason:e.reason,replacementReason:e.replacementReason});
    validateDecision(cmd,e.requestedCents,s,e.createdAt);
    if(cmd.reason!==e.reason||cmd.sourceReference!==e.sourceReference||cmd.replacementReason!==e.replacementReason||
      proposalHash({supplementId:e.supplementId,submissionId:e.submissionId,...cmd})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function determinationAt(c:PoolClient,submissionId:string,revision?:number){
  const row=(await c.query(select+' WHERE e.submission_id=$1 AND ($2::int IS NULL OR e.revision=$2) ORDER BY e.revision DESC LIMIT 1',[submissionId,revision??null])).rows[0];
  return row?checked(row):null;
}
async function frozen(c:PoolClient,id:string,submissionId:string){
  const s=await packageSubmissionById(c,id,submissionId),p=await packageEditionAt(c,id,s.editionRevision);
  if(!p||p.id!==s.editionId||p.sha256!==s.editionSha256||p.sourceSha256!==s.sourceSha256||!cents(p.report.supplement.requestedCents))return corrupt();
  return {s,requestedCents:p.report.supplement.requestedCents as string};
}
export async function determinationManifest(c:PoolClient,branches:readonly string[],submissions:{event:V}[],claimId?:string){
  const {rows}=await c.query(select+' WHERE e.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR e.claim_id=$2) ORDER BY e.submission_id,e.revision',[branches,claimId??null]);
  const originals=new Map(submissions.map(x=>[x.event.id,x.event.sha256])),heads=new Map<string,V>();
  return rows.map(row=>{
    const event=checked(row),prior=heads.get(event.submissionId);
    if(originals.get(event.submissionId)!==event.submissionSha256||event.revision!==(prior?.revision??0)+1||event.previousSha256!==(prior?.sha256??null))return corrupt();
    heads.set(event.submissionId,event);return {event,requestKey:row.request_key,requestSha256:row.request_sha256};
  });
}
export function registerDeterminations(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/supplements/:id/package-submissions/:submissionId/determinations',opts={preHandler:guard};
  for(const history of [false,true])app.get(path+(history?'/history':''),opts,async(request,reply)=>{
    const params=request.params as V,id=idOf(params.id),submissionId=idOf(params.submissionId),ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>!history||k!=='beforeRevision')||q.beforeRevision!==undefined&&
      (typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid determination history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:read',false);await supplementRow(c,now,id,'supplements:read',false);
      const {s,requestedCents}=await frozen(c,id,submissionId);
      if(history){
        const {rows}=await c.query(select+' WHERE e.submission_id=$1 AND ($2::int IS NULL OR e.revision<$2) ORDER BY e.revision DESC LIMIT 26',[submissionId,q.beforeRevision??null]);
        const items=rows.slice(0,25).map(checked);return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
      }
      const latest=await determinationAt(c,submissionId);
      return {supplementId:id,submissionId,submissionSha256:s.sha256,submittedDate:s.submittedDate,timeZone:s.timeZone,
        requestedCents,revision:latest?.revision??0,latest,approvedCents:latest?.approvedCents??null};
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
      const {r,job}=await supplementRow(c,now,id,'supplements:write'),{s,requestedCents}=await frozen(c,id,submissionId);
      const duplicate=(await c.query(select+' WHERE e.actor=$1 AND e.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.submission_id!==submissionId||duplicate.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:checked(duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept new determinations.');
      const prior=await determinationAt(c,submissionId);
      if(s.sha256!==cmd.submissionSha256||cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))
        throw new ApiError('REVISION_CONFLICT',409,'The submission or determination changed. Refresh before saving.');
      const createdAt=new Date().toISOString();validateDecision(cmd,requestedCents,s,createdAt);
      const event={id:randomUUID(),supplementId:id,claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,submissionId,submissionSha256:s.sha256,
        editionId:s.editionId,editionRevision:s.editionRevision,editionSha256:s.editionSha256,requestedCents,decision:cmd.decision,approvedCents:cmd.approvedCents,
        determinationDate:cmd.determinationDate,timeZone:s.timeZone,sourceReference:cmd.sourceReference,reason:cmd.reason,replacementReason:cmd.replacementReason,
        revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,supplement_id,claim_id,job_id,branch_id,submission_id,submission_revision,submission_sha256,revision,
        id,actor,previous_revision,previous_sha256,decision,requested_cents,approved_cents,event,event_sha256,request_key,request_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,[now.tenantId,now.entityId,id,r.claimId,r.jobId,r.branchId,
        submissionId,s.revision,s.sha256,event.revision,event.id,event.actor,prior?.revision??null,event.previousSha256,event.decision,requestedCents,event.approvedCents,event,hash,key,digest]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
