import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {packageEditionAt} from './package-editions.js';
import {editionDecision} from './package-reviews.js';
import {supplementPackageSource} from './package-preview.js';
import {supplementMember,supplementRow} from './service.js';

type V=Record<string,any>;
const table='roof_ops.supplement_package_submission';
const select=`SELECT t.*,r.event AS decision,r.event_sha256 AS decision_sha,e.claim_version_id,c.snapshot AS claim_snapshot,c.snapshot_sha256 AS claim_sha
  FROM ${table} t JOIN roof_ops.supplement_package_review r ON (r.tenant_id,r.entity_id,r.supplement_id,r.revision)=(t.tenant_id,t.entity_id,t.supplement_id,t.review_revision)
  JOIN roof_ops.supplement_package_edition e ON (e.tenant_id,e.entity_id,e.id)=(t.tenant_id,t.entity_id,t.edition_id)
  JOIN roof_ops.insurance_claim_version c ON (c.tenant_id,c.entity_id,c.id)=(e.tenant_id,e.entity_id,e.claim_version_id)`;
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('PACKAGE_SUBMISSION_INTEGRITY',503,'The reported external submission could not be verified.');};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function idOf(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))return invalid('Select a valid record.');return v.toLowerCase();}
function text(v:unknown,max:number){if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f\x7f]/.test(v))return invalid('Enter the recipient, submission reference and evidence source.');return v.trim();}
export function zone(v:unknown){
  if(typeof v!=='string'||v.length>100||!/^[A-Za-z][A-Za-z0-9_+/.-]*$/.test(v))return invalid('Use a valid reporting time zone.');
  try{return new Intl.DateTimeFormat('en-US',{timeZone:v}).resolvedOptions().timeZone;}
  catch{return invalid('Use a valid reporting time zone.');}
}
export function calendarDay(v:string,timeZone:string){
  const d=new Date(v);if(!Number.isFinite(d.getTime()))return invalid('Invalid event timestamp.');
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:zone(timeZone),year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
  return ['year','month','day'].map(type=>parts.find(p=>p.type===type)!.value).join('-');
}
export function isoDate(v:unknown){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'0001-01-01'||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||
    new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)return invalid('Enter a valid submission date.');
  return v;
}
export function validateSubmissionDay(submittedDate:string,lossDate:string,approvedAt:string,recordedAt:string,timeZone:string):void{
  const day=isoDate(submittedDate);
  if(day<isoDate(lossDate)||day<calendarDay(approvedAt,timeZone)||day>calendarDay(recordedAt,timeZone))
    return invalid('Use an observed date from the approval and loss dates through today in the reporting time zone.');
}
const fields=['editionId','editionRevision','editionSha256','reviewId','reviewSha256','sourceSha256','submittedDate','channel','recipient','submissionReference','sourceReference'];
function parse(p:V){
  exact(p,[...fields,'timeZone'],fields);
  if(!Number.isSafeInteger(p.editionRevision)||p.editionRevision<1||p.editionRevision>2147483647||!sha(p.editionSha256)||!sha(p.reviewSha256)||!sha(p.sourceSha256)||
    !['email','carrier_portal','postal_mail','in_person','other'].includes(p.channel))return invalid('Choose the exact approved edition and the actual submission channel.');
  return {editionId:idOf(p.editionId),editionRevision:p.editionRevision,editionSha256:p.editionSha256,reviewId:idOf(p.reviewId),reviewSha256:p.reviewSha256,
    sourceSha256:p.sourceSha256,submittedDate:isoDate(p.submittedDate),timeZone:zone(p.timeZone===undefined?'UTC':p.timeZone),channel:p.channel,
    recipient:text(p.recipient,200),submissionReference:text(p.submissionReference,120),sourceReference:text(p.sourceReference,200)};
}
function checked(row:V):V{
  const e=row.event,d=row.decision,c=row.claim_snapshot;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.supplementId!==row.supplement_id||e.claimId!==row.claim_id||e.jobId!==row.job_id||
    e.branchId!==row.branch_id||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.editionId!==row.edition_id||e.editionRevision!==row.edition_revision||e.editionSha256!==row.edition_sha256||
    e.reviewId!==row.review_id||e.reviewSha256!==row.review_sha256||e.reviewSha256!==row.decision_sha||proposalHash(d)!==row.decision_sha||
    d.id!==e.reviewId||d.revision!==row.review_revision||d.editionId!==e.editionId||d.editionRevision!==e.editionRevision||d.editionSha256!==e.editionSha256||
    d.decision!=='approve'||d.actor===d.preparedBy||d.sourceSha256!==e.sourceSha256||d.supplementId!==e.supplementId||d.claimId!==e.claimId||
    d.jobId!==e.jobId||d.branchId!==e.branchId||proposalHash(c)!==row.claim_sha||c.id!==e.claimId||c.jobId!==e.jobId||c.branchId!==e.branchId)return corrupt();
  try{
    const p=parse(Object.fromEntries([...fields,'timeZone'].map(k=>[k,e[k]])));
    validateSubmissionDay(e.submittedDate,c.data.lossDate,d.createdAt,e.createdAt,e.timeZone);
    if(proposalHash({supplementId:e.supplementId,...p})!==row.request_sha256||Object.entries(p).some(([k,v])=>v!==e[k]))return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function packageSubmissionManifest(c:PoolClient,branches:readonly string[],reviews:{event:V}[],claimId?:string){
  const {rows}=await c.query(select+' WHERE t.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR t.claim_id=$2) ORDER BY t.supplement_id,t.revision',[branches,claimId??null]);
  const decisions=new Map(reviews.map(x=>[x.event.id,x.event.sha256])),heads=new Map<string,V>();
  return rows.map(row=>{
    const event=checked(row),prior=heads.get(event.supplementId);
    if(decisions.get(event.reviewId)!==event.reviewSha256||event.revision!==(prior?.revision??0)+1||
      event.previousSha256!==(prior?.sha256??null)||event.editionRevision<=(prior?.editionRevision??0))return corrupt();
    heads.set(event.supplementId,event);return {event,requestKey:row.request_key,requestSha256:row.request_sha256};
  });
}
export async function packageSubmissionById(c:PoolClient,supplementId:string,submissionId:string){
  const row=(await c.query(select+' WHERE t.supplement_id=$1 AND t.id=$2',[supplementId,submissionId])).rows[0];
  if(!row)throw new ApiError('NOT_FOUND',404,'External submission not found.');
  return checked(row);
}
export async function submissionsByIds(c:PoolClient,ids:string[]){
  const {rows}=await c.query(select+' WHERE t.id=ANY($1::uuid[])',[ids]);
  return new Map(rows.map(r=>[r.id,checked(r)]));
}
export function registerPackageSubmissions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/supplements/:id/package-submissions',opts={preHandler:guard};
  for(const detail of [false,true])app.get(path+(detail?'/:submissionId':''),opts,async(request,reply)=>{
    const params=request.params as V,id=idOf(params.id),submissionId=detail?idOf(params.submissionId):null,ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>detail||k!=='beforeRevision')||q.beforeRevision!==undefined&&
      (typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid submission history query.');
    const result=await withScope(pool,ctx,async c=>{
      const {sourceSha256:currentSourceSha256}=await supplementPackageSource(c,ctx,id),head=await packageEditionAt(c,id);
      const superseded=(event:V)=>event.editionId!==head?.id||event.sourceSha256!==currentSourceSha256;
      if(detail){
        const event=await packageSubmissionById(c,id,submissionId!);return {event,currentSourceSha256,superseded:superseded(event)};
      }
      const currentEdition=head?{id:head.id,revision:head.revision,sha256:head.sha256,sourceSha256:head.sourceSha256,sourceChanged:head.sourceSha256!==currentSourceSha256}:null;
      const currentReview=head?await editionDecision(c,id,head.id):null;
      const {rows}=await c.query(select+' WHERE t.supplement_id=$1 AND ($2::int IS NULL OR t.revision<$2) ORDER BY t.revision DESC LIMIT 26',[id,q.beforeRevision??null]);
      const items:V[]=rows.slice(0,25).map(row=>{const event=checked(row);return {...event,superseded:superseded(event)};});
      const revision=q.beforeRevision===undefined?rows[0]?.revision:(await c.query(`SELECT max(revision) AS n FROM ${table} WHERE supplement_id=$1`,[id])).rows[0].n;
      return {supplementId:id,revision:revision??0,currentSourceSha256,currentEdition,currentReview,items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const id=idOf((request.params as V).id),ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const cmd=parse(request.body as V),digest=proposalHash({supplementId:id,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,claim,job}=await supplementRow(c,now,id,'supplements:write');
      const duplicate=(await c.query(select+' WHERE t.actor=$1 AND t.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:checked(duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept external submission observations.');
      const edition=await packageEditionAt(c,id);
      if(!edition||edition.id!==cmd.editionId||edition.revision!==cmd.editionRevision||edition.sha256!==cmd.editionSha256||
        edition.sourceSha256!==cmd.sourceSha256)return conflict('Select the current approved package edition.');
      const review=await editionDecision(c,id,edition.id);
      if(!review||review.decision!=='approve'||review.id!==cmd.reviewId||review.sha256!==cmd.reviewSha256)return conflict('A matching independent approval is required.');
      const latest=(await c.query(select+' WHERE t.supplement_id=$1 ORDER BY t.revision DESC LIMIT 1',[id])).rows[0],prior=latest?checked(latest):null;
      if(prior&&prior.editionRevision>=edition.revision)return conflict('An external submission is already recorded for this edition.');
      const {sourceSha256}=await supplementPackageSource(c,now,id);
      if(sourceSha256!==cmd.sourceSha256)return conflict('The package changed after approval. Review a new edition.');
      const createdAt=new Date().toISOString();
      validateSubmissionDay(cmd.submittedDate,claim.data.lossDate,review.createdAt,createdAt,cmd.timeZone);
      const event={id:randomUUID(),supplementId:id,claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,revision:(prior?.revision??0)+1,previousSha256:prior?.sha256??null,
        ...cmd,actor:now.subject,createdAt};
      const hash=proposalHash(event);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,supplement_id,claim_id,job_id,branch_id,revision,id,actor,previous_revision,previous_sha256,edition_id,
        edition_revision,edition_sha256,review_id,review_revision,review_sha256,event,event_sha256,request_key,request_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [now.tenantId,now.entityId,id,r.claimId,r.jobId,r.branchId,event.revision,event.id,event.actor,prior?.revision??null,event.previousSha256,edition.id,
          edition.revision,edition.sha256,review.id,review.revision,review.sha256,event,hash,key,digest]);
      return {event:{...event,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
