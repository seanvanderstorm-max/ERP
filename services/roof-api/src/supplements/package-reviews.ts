import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {packageEditionAt} from './package-editions.js';
import {supplementPackageSource} from './package-preview.js';
import {supplementMember,supplementRow} from './service.js';

type V=Record<string,any>;
const table='roof_ops.supplement_package_review';
const select=`SELECT r.*,e.event AS retained_edition,e.event_sha256 AS retained_sha FROM ${table} r
  JOIN roof_ops.supplement_package_edition e ON (e.tenant_id,e.entity_id,e.supplement_id,e.revision)=(r.tenant_id,r.entity_id,r.supplement_id,r.edition_revision)`;
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('PACKAGE_REVIEW_INTEGRITY',503,'The saved package decision could not be verified.');};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function parse(p:V){
  exact(p,['editionId','editionRevision','editionSha256','sourceSha256','decision','reason']);
  if(typeof p.editionId!=='string'||!uuidPattern.test(p.editionId)||!Number.isSafeInteger(p.editionRevision)||p.editionRevision<1||p.editionRevision>2147483647||
    !sha(p.editionSha256)||!sha(p.sourceSha256)||!['approve','return'].includes(p.decision)||typeof p.reason!=='string'||!p.reason.trim()||
    p.reason.length>500||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(p.reason))return invalid('Select an exact edition, a decision and a reason of up to 500 characters.');
  return {editionId:p.editionId.toLowerCase(),editionRevision:p.editionRevision,editionSha256:p.editionSha256,sourceSha256:p.sourceSha256,decision:p.decision,reason:p.reason.trim()};
}
function checked(row:V):V{
  const e=row.event,s=row.retained_edition;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.preparedBy!==row.prepared_by||e.actor===e.preparedBy||
    e.supplementId!==row.supplement_id||e.claimId!==row.claim_id||e.jobId!==row.job_id||e.branchId!==row.branch_id||e.revision!==row.revision||
    e.previousSha256!==row.previous_sha256||e.editionId!==row.edition_id||e.editionRevision!==row.edition_revision||e.editionSha256!==row.edition_sha256||
    row.retained_sha!==e.editionSha256||proposalHash(s)!==row.retained_sha||s.id!==e.editionId||s.revision!==e.editionRevision||
    s.sourceSha256!==e.sourceSha256||s.actor!==e.preparedBy||s.supplementId!==e.supplementId||s.claimId!==e.claimId||s.jobId!==e.jobId||s.branchId!==e.branchId||
    proposalHash(s.report)!==e.sourceSha256)return corrupt();
  try{
    const command=parse({editionId:e.editionId,editionRevision:e.editionRevision,editionSha256:e.editionSha256,sourceSha256:e.sourceSha256,decision:e.decision,reason:e.reason});
    if(command.reason!==e.reason||proposalHash({supplementId:e.supplementId,...command})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function editionDecision(c:PoolClient,supplementId:string,editionId:string){
  const row=(await c.query(select+' WHERE r.supplement_id=$1 AND r.edition_id=$2',[supplementId,editionId])).rows[0];
  return row?checked(row):null;
}
export async function packageReviewManifest(c:PoolClient,branches:readonly string[],editions:{event:V}[],claimId?:string){
  const {rows}=await c.query(select+' WHERE r.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR r.claim_id=$2) ORDER BY r.supplement_id,r.revision',[branches,claimId??null]);
  const retained=new Map(editions.map(x=>[x.event.id,x.event.sha256])),heads=new Map<string,V>();
  return rows.map(row=>{
    const event=checked(row),prior=heads.get(event.supplementId);
    if(event.revision!==(prior?.revision??0)+1||event.previousSha256!==(prior?.sha256??null)||event.editionRevision<=(prior?.editionRevision??0)||
      retained.get(event.editionId)!==event.editionSha256)return corrupt();
    heads.set(event.supplementId,event);
    return {event,requestKey:row.request_key,requestSha256:row.request_sha256};
  });
}
function revision(v:unknown){
  if(typeof v!=='string'||!/^[1-9]\d{0,9}$/.test(v)||Number(v)>2147483647)return invalid('Use a valid revision number.');
  return Number(v);
}
export function registerPackageReviews(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const base='/v1/supplements/:id',path=base+'/package-reviews',opts={preHandler:guard};
  function idOf(request:FastifyRequest){const id=(request.params as V).id;if(typeof id!=='string'||!uuidPattern.test(id))return invalid('Select a valid supplement.');return id.toLowerCase();}
  for(const detail of [false,true])app.get(detail?base+'/package-editions/:revision/review':path,opts,async(request,reply)=>{
    const id=idOf(request),ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>detail||k!=='beforeRevision'))return invalid('Unknown package review query field.');
    const before=q.beforeRevision===undefined?null:revision(q.beforeRevision),selected=detail?revision((request.params as V).revision):null;
    const result=await withScope(pool,ctx,async c=>{
      const {sourceSha256:currentSourceSha256}=await supplementPackageSource(c,ctx,id),head=await packageEditionAt(c,id);
      const currentEdition=head?{id:head.id,revision:head.revision,sha256:head.sha256,sourceSha256:head.sourceSha256,actor:head.actor,sourceChanged:head.sourceSha256!==currentSourceSha256}:null;
      if(detail){
        const edition=selected===head?.revision?head:await packageEditionAt(c,id,selected!);
        if(!edition)throw new ApiError('NOT_FOUND',404,'Package edition not found.');
        const decision=await editionDecision(c,id,edition.id);
        return {decision,currentSourceSha256,superseded:edition.id!==head?.id||edition.sourceSha256!==currentSourceSha256};
      }
      const {rows}=await c.query(select+' WHERE r.supplement_id=$1 AND ($2::int IS NULL OR r.revision<$2) ORDER BY r.revision DESC LIMIT 26',[id,before]);
      const items:V[]=rows.slice(0,25).map(r=>{const e=checked(r);return {...e,superseded:e.editionId!==head?.id||e.sourceSha256!==currentSourceSha256};});
      const latest=before===null?rows[0]?.revision:(await c.query(`SELECT max(revision) AS n FROM ${table} WHERE supplement_id=$1`,[id])).rows[0].n;
      return {supplementId:id,revision:latest??0,currentSourceSha256,currentEdition,items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const id=idOf(request),ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const command=parse(request.body as V),digest=proposalHash({supplementId:id,...command});
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await supplementRow(c,now,id,'supplements:write');
      const duplicate=(await c.query(select+' WHERE r.actor=$1 AND r.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:checked(duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept package reviews.');
      const edition=await packageEditionAt(c,id);
      if(!edition||edition.id!==command.editionId||edition.revision!==command.editionRevision||edition.sha256!==command.editionSha256||
        edition.sourceSha256!==command.sourceSha256)return conflict('Select the latest saved edition for review.');
      if(edition.actor===now.subject)throw new ApiError('SEPARATION_OF_DUTIES',403,'Another team member must review this edition.');
      const previous=(await c.query(select+' WHERE r.supplement_id=$1 ORDER BY r.revision DESC LIMIT 1',[id])).rows[0],prior=previous?checked(previous):null;
      if(prior&&prior.editionRevision>=edition.revision)return conflict('This edition already has a recorded decision.');
      const {sourceSha256}=await supplementPackageSource(c,now,id);
      if(sourceSha256!==edition.sourceSha256)return conflict('The package sources changed. A new edition is required.');
      const e={id:randomUUID(),supplementId:id,claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,revision:(prior?.revision??0)+1,previousSha256:prior?.sha256??null,
        ...command,preparedBy:edition.actor,actor:now.subject,createdAt:new Date().toISOString()};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,supplement_id,claim_id,job_id,branch_id,revision,id,actor,prepared_by,edition_id,edition_revision,
        edition_sha256,previous_revision,previous_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [now.tenantId,now.entityId,id,r.claimId,r.jobId,r.branchId,e.revision,e.id,e.actor,e.preparedBy,e.editionId,e.editionRevision,e.editionSha256,prior?.revision??null,
          e.previousSha256,e,hash,key,digest]);
      return {event:{...e,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
