import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {evidenceSource,evidenceVersion} from '../supplement-evidence/service.js';
import {packageCoverage,packageEvidenceItem,packageIdentities,supplementPackageSource} from './package-preview.js';
import {supplementMember,supplementRow} from './service.js';

type V=Record<string,any>;
const table='roof_ops.supplement_package_edition';
const select=`SELECT e.*,s.snapshot AS supplement_snapshot,s.snapshot_sha256 AS supplement_sha,
  c.snapshot AS claim_snapshot,c.snapshot_sha256 AS claim_sha
  FROM ${table} e JOIN roof_ops.insurance_supplement_version s ON (s.tenant_id,s.entity_id,s.id)=(e.tenant_id,e.entity_id,e.supplement_version_id)
  JOIN roof_ops.insurance_claim_version c ON (c.tenant_id,c.entity_id,c.id)=(e.tenant_id,e.entity_id,e.claim_version_id)`;
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('PACKAGE_EDITION_INTEGRITY',503,'The saved supplement package evidence could not be verified.');};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const same=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
function parse(p:V){
  exact(p,['expectedRevision','expectedSha256','sourceSha256','note']);
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null:!sha(p.expectedSha256))||!sha(p.sourceSha256)||
    typeof p.note!=='string'||!p.note.trim()||p.note.length>500||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(p.note))
    return invalid('Use the current edition and preview checksums and a preparer note up to 500 characters.');
  return {expectedRevision:p.expectedRevision,expectedSha256:p.expectedSha256,sourceSha256:p.sourceSha256,note:p.note.trim()};
}
function checked(row:V):V{
  const e=row.event,r=e.report,s=row.supplement_snapshot,c=row.claim_snapshot;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.actor!==row.actor||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||
    e.sourceSha256!==row.source_sha256||proposalHash(r)!==e.sourceSha256||e.supplementId!==row.supplement_id||e.supplementVersionId!==row.supplement_version_id||
    e.claimId!==row.claim_id||e.branchId!==row.branch_id||e.jobId!==row.job_id||s.id!==e.supplementId||s.claimId!==e.claimId||s.jobId!==e.jobId||s.branchId!==e.branchId||
    c.id!==e.claimId||c.jobId!==e.jobId||c.branchId!==e.branchId||proposalHash(s)!==row.supplement_sha||proposalHash(c)!==row.claim_sha||
    r.format!=='roofus-supplement-package-v1'||r.financialEffect!=='none'||r.delivery!=='not_sent'||r.job.id!==e.jobId||r.job.branchId!==e.branchId)return corrupt();
  const pins=packageIdentities(s,{id:row.supplement_version_id,snapshot_sha256:row.supplement_sha},c,{id:row.claim_version_id,snapshot_sha256:row.claim_sha});
  if(!same(r.supplement,pins.supplement)||!same(r.claim,pins.claim))return corrupt();
  try{
    const command=parse({expectedRevision:e.revision-1,expectedSha256:e.previousSha256,sourceSha256:e.sourceSha256,note:e.note});
    if(command.note!==e.note||proposalHash({supplementId:e.supplementId,...command})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function packageEditionAt(c:PoolClient,id:string,revision?:number){
  const rows=revision===undefined?(await c.query(select+' WHERE e.supplement_id=$1 ORDER BY e.revision DESC LIMIT 1',[id])).rows:
    (await c.query(select+' WHERE e.supplement_id=$1 AND e.revision=$2',[id,revision])).rows;
  return rows[0]?checked(rows[0]):null;
}
export async function packageEditionManifest(c:PoolClient,branches:readonly string[],links:{event:V}[],reversals:{event:V}[],claimId?:string){
  const {rows}=await c.query(select+' WHERE e.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR e.claim_id=$2) ORDER BY e.supplement_id,e.revision',[branches,claimId??null]);
  const heads=new Map<string,V>(),items=[];
  for(const row of rows){
    const e=checked(row),prev=heads.get(e.supplementId);
    if(e.revision!==(prev?.revision??0)+1||e.previousSha256!==(prev?.sha256??null)||e.sourceSha256===prev?.sourceSha256)return corrupt();
    const s=row.supplement_snapshot,counts=e.report.coverage,packet=e.report.evidence;
    const savedLinks=links.filter(x=>x.event.supplement.id===s.id&&x.event.revision<=counts.linkCount);
    const savedCorrections=reversals.filter(x=>x.event.supplement.id===s.id&&x.event.correctionRevision<=counts.reversalCount);
    if(savedCorrections.some(x=>x.event.afterLinkRevision>counts.linkCount)||!same(counts,packageCoverage(s,savedLinks,savedCorrections)))return corrupt();
    const statusCounts={needed:0,gathering:0,obtained:0,not_needed:0};
    let previousId='';
    if(!Array.isArray(packet.items)||packet.count!==packet.items.length)return corrupt();
    for(const item of packet.items){
      if(typeof item.id!=='string'||item.id<=previousId||!uuidPattern.test(item.versionId))return corrupt();
      previousId=item.id;
      const v=(await c.query('SELECT * FROM roof_ops.supplement_evidence_version WHERE id=$1 AND record_id=$2',[item.versionId,item.id])).rows[0];
      if(!v)return corrupt();
      const snapshot=v.snapshot;await evidenceVersion(c,snapshot,v);
      const stale=await evidenceSource(c,snapshot,s);
      if(!same(item,packageEvidenceItem(snapshot,v,stale)))return corrupt();
      statusCounts[snapshot.data.status as keyof typeof statusCounts]++;
    }
    if(!same(statusCounts,packet.statusCounts))return corrupt();
    heads.set(e.supplementId,e);
    items.push({event:e,requestKey:row.request_key,requestSha256:row.request_sha256});
  }
  return items;
}
function revisionParam(v:unknown){
  if(typeof v!=='string'||!/^[1-9]\d{0,9}$/.test(v)||Number(v)>2147483647)return invalid('Use a valid edition number.');
  return Number(v);
}
export function registerPackageEditions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/supplements/:id/package-editions',opts={preHandler:guard};
  function supplementId(request:FastifyRequest){const id=(request.params as V).id;if(typeof id!=='string'||!uuidPattern.test(id))return invalid('Select a valid supplement.');return id.toLowerCase();}
  for(const detail of [false,true])app.get(path+(detail?'/:revision':''),opts,async(request,reply)=>{
    const id=supplementId(request),ctx=context(request),q=request.query as V;
    if(Object.keys(q).some(k=>detail||k!=='beforeRevision'))return invalid('Unknown edition query field.');
    const before=q.beforeRevision===undefined?null:revisionParam(q.beforeRevision);
    const revision=detail?revisionParam((request.params as V).revision):null;
    const result=await withScope(pool,ctx,async c=>{
      const {sourceSha256:currentSourceSha256}=await supplementPackageSource(c,ctx,id);
      if(detail){
        const e=await packageEditionAt(c,id,revision!);
        if(!e)throw new ApiError('NOT_FOUND',404,'Package edition not found.');
        return {edition:{...e,sourceChanged:e.sourceSha256!==currentSourceSha256},currentSourceSha256};
      }
      const {rows}=await c.query(select+' WHERE e.supplement_id=$1 AND ($2::int IS NULL OR e.revision<$2) ORDER BY e.revision DESC LIMIT 26',[id,before]);
      const items:V[]=rows.slice(0,25).map(row=>{const {report,...summary}=checked(row);return {...summary,sourceChanged:summary.sourceSha256!==currentSourceSha256};});
      const head=before===null?rows[0]?.revision:(await c.query(`SELECT max(revision) AS revision FROM ${table} WHERE supplement_id=$1`,[id])).rows[0].revision;
      return {supplementId:id,revision:head??0,currentSourceSha256,items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(request,reply)=>{
    const id=supplementId(request),ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const command=parse(request.body as V),digest=proposalHash({supplementId:id,...command});
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:write');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await supplementRow(c,now,id,'supplements:write');
      const duplicate=(await c.query(select+' WHERE e.actor=$1 AND e.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.supplement_id!==id||duplicate.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {edition:checked(duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept package editions.');
      const prior=await packageEditionAt(c,id);
      if((prior?.revision??0)!==command.expectedRevision||(prior?.sha256??null)!==command.expectedSha256)return conflict('The saved editions changed. Refresh their history.');
      const {sourceSha256,report}=await supplementPackageSource(c,now,id);
      if(sourceSha256!==command.sourceSha256)return conflict('The package sources changed. Review the updated preview.');
      if(sourceSha256===prior?.sourceSha256)return conflict('An edition already retains this version of the package.');
      const e={id:randomUUID(),supplementId:id,claimId:r.claimId,jobId:r.jobId,branchId:r.branchId,supplementVersionId:report.supplement.versionId,
        revision:command.expectedRevision+1,previousSha256:command.expectedSha256,sourceSha256,report,note:command.note,actor:now.subject,createdAt:new Date().toISOString()};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,supplement_id,claim_id,job_id,branch_id,revision,id,actor,previous_revision,previous_sha256,
        supplement_version_id,claim_version_id,source_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [now.tenantId,now.entityId,id,r.claimId,r.jobId,r.branchId,e.revision,e.id,e.actor,prior?.revision??null,e.previousSha256,e.supplementVersionId,
          report.claim.versionId,sourceSha256,e,hash,key,digest]);
      return {edition:{...e,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
