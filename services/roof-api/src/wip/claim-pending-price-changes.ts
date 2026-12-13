import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,positive,sha,type V} from '../claims/amendment-base.js';
import {decisionAt} from '../claims/amendment-decisions.js';
import {amendmentAccess,amendmentAt,amendmentTable} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {supplementRow,supplementVersion} from '../supplements/service.js';
import {determinationAt} from '../supplements/submission-determinations.js';
import {workpaperCorrupt,workpaperMissing} from './contract-facts.js';
import {signedJobAccess} from './signed-job-base.js';

const zone='America/Chicago',claimGrants=['claims:read','supplements:read'];
const day=(v:string)=>calendarDay(v,zone);
type Kind='pending_supplement'|'unsigned_customer_change';
type Proof={source:V;evidence:V;privateProof:boolean};
function proof(job:V,kind:Kind,recordId:string,revision:number,decisionRevision:number,details:V,evidence:V,privateProof=false):Proof{
  const data={id:recordId,sourceKind:kind,jobId:job.id,customerId:job.customerId,revision,decisionRevision,
    economicKey:'supplement/'+details.supplementId,...details};
  const sha256=proposalHash({data,evidence});
  const apiPath='/v1/jobs/'+job.id+'/wip-workpaper/claim-pending-sources/'+[kind,recordId,revision,decisionRevision,sha256].join('/');
  return {source:{...data,sha256,apiPath},evidence,privateProof};
}
async function supplementProof(c:PoolClient,now:RequestContext,job:V,recordId:string,revision:number):Promise<Proof>{
  const raw=(await c.query('SELECT s.id FROM roof_ops.insurance_supplement s WHERE id=$1 AND job_id=$2 AND branch_id=$3',[recordId,job.id,job.branchId])).rows[0];
  if(!raw)return workpaperMissing();
  const {r,job:claimJob}=await supplementRow(c,now,recordId,'claims:read',false);
  if(claimJob.customerId!==job.customerId)return workpaperCorrupt();
  const v=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=$2',[recordId,revision])).rows[0];
  if(!v)return workpaperMissing();
  await supplementVersion(c,r,v);
  const data=v.snapshot.data,localDate=day(v.created_at.toISOString());
  return proof(job,'pending_supplement',recordId,revision,0,{claimId:r.claimId,supplementId:r.id,
    reference:data.reference||data.title,status:data.status,amountCents:data.requestedCents,asOfDate:data.observedDate||localDate},
    {title:data.title,reference:data.reference,description:data.description,requestedCents:data.requestedCents,responseCents:data.responseCents,
      status:data.status,observedDate:data.observedDate||null,recordedAt:v.created_at.toISOString(),versionId:v.id,versionSha256:v.snapshot_sha256});
}
async function amendmentProof(c:PoolClient,now:RequestContext,job:V,recordId:string,revision:number,decisionRevision:number):Promise<Proof>{
  const raw=(await c.query('SELECT claim_id FROM '+amendmentTable+' WHERE amendment_id=$1 AND revision=1 AND job_id=$2 AND branch_id=$3',[recordId,job.id,job.branchId])).rows[0];
  if(!raw)return workpaperMissing();
  const allowed=await amendmentAccess(c,now,raw.claim_id,false);
  const a=await amendmentAt(c,raw.claim_id,recordId,revision),d=decisionRevision?await decisionAt(c,raw.claim_id,recordId,decisionRevision):null;
  if(!a||decisionRevision&&!d)return workpaperMissing();
  if(allowed.job.customerId!==job.customerId||a.base.customerId!==job.customerId||d&&d.customerId!==job.customerId)return workpaperCorrupt();
  const counter=d&&['counteroffer_pending','counter_accepted_awaiting_edition'].includes(d.decisionStatus);
  const sourceDate=day(a.createdAt),decisionDay=d?day(d.createdAt):sourceDate;
  return proof(job,'unsigned_customer_change',recordId,revision,decisionRevision,{claimId:raw.claim_id,supplementId:a.supplementEdition.supplementId,
    baseSha256:a.base.sha256,reference:a.title,status:d?.decisionStatus??a.status,
    amountCents:counter?d.proposedNetCents:a.pricing?.totals?.netChangeCents??null,asOfDate:sourceDate>decisionDay?sourceDate:decisionDay},
    {title:a.title,description:a.description,amendmentVersionId:a.id,amendmentSha256:a.sha256,supplementEdition:a.supplementEdition,
      pricing:a.pricing?.totals??null,decision:d?{id:d.id,revision:d.revision,sha256:d.sha256,status:d.decisionStatus,sourceReference:d.sourceReference??null,
        evidence:d.evidence??null,recordedAt:d.createdAt}:null},a.base.evidence.kind==='job_document'||d?.evidence?.kind==='job_document');
}

/** The same supplement and its customer's counterproposal may have different amounts. They share an economic key and never increase accepted price. */
export async function claimPendingPriceChanges(c:PoolClient,now:RequestContext,job:V,cutoff:string):Promise<{scope:'available'|'restricted';items:V[]}>{
  for(const g of ['jobs:read','contracts:read','finance:read'])requireGrant(now,g,job.branchId);
  if(!claimGrants.every(g=>now.grants.includes(g)))return {scope:'restricted',items:[]};
  const items:V[]=[],docs=now.grants.includes('documents:read');
  const supplements=(await c.query(`SELECT DISTINCT ON(s.id) s.id,v.number,v.id AS version_id FROM roof_ops.insurance_supplement s
    JOIN roof_ops.insurance_supplement_version v ON(v.tenant_id,v.entity_id,v.record_id)=(s.tenant_id,s.entity_id,s.id)
    WHERE s.job_id=$1 AND s.branch_id=$2 AND (v.created_at AT TIME ZONE 'America/Chicago')::date<=$3::date AND
    COALESCE(NULLIF(v.snapshot#>>'{data,observedDate}','')::date,$3::date)<=$3::date ORDER BY s.id,v.number DESC`,[job.id,job.branchId,cutoff])).rows;
  for(const s of supplements){
    const p=await supplementProof(c,now,job,s.id,s.number);
    if(['closed','response_received'].includes(p.source.status))continue;
    // A recorded carrier decision concludes the request for its specific submitted version. An edited or new request keeps its own history.
    const decisions=(await c.query(`SELECT DISTINCT ON(d.submission_id) d.submission_id,d.revision FROM roof_ops.supplement_submission_determination d
      JOIN roof_ops.supplement_package_edition e ON(e.tenant_id,e.entity_id,e.id)=(d.tenant_id,d.entity_id,(d.event->>'editionId')::uuid)
      WHERE d.supplement_id=$1 AND e.supplement_version_id=$2 AND ((d.event->>'createdAt')::timestamptz AT TIME ZONE 'America/Chicago')::date<=$3::date
      AND (d.event->>'determinationDate')::date<=$3::date ORDER BY d.submission_id,d.revision DESC`,[s.id,s.version_id,cutoff])).rows;
    for(const r of decisions){const d=await determinationAt(c,r.submission_id,r.revision);if(!d||d.jobId!==job.id||d.supplementId!==s.id)return workpaperCorrupt();}
    if(!decisions.length)items.push(p.source);
  }
  const amendments=(await c.query(`SELECT DISTINCT ON(a.amendment_id) a.amendment_id,a.revision,COALESCE(d.revision,0) AS decision_revision
    FROM `+amendmentTable+` a LEFT JOIN LATERAL(SELECT x.revision FROM roof_ops.customer_amendment_decision x
    WHERE (x.tenant_id,x.entity_id,x.amendment_id)=(a.tenant_id,a.entity_id,a.amendment_id)
    AND ((x.event->>'createdAt')::timestamptz AT TIME ZONE 'America/Chicago')::date<=$3::date ORDER BY x.revision DESC LIMIT 1)d ON true
    WHERE a.job_id=$1 AND a.branch_id=$2 AND ((a.event->>'createdAt')::timestamptz AT TIME ZONE 'America/Chicago')::date<=$3::date
    ORDER BY a.amendment_id,a.revision DESC`,[job.id,job.branchId,cutoff])).rows;
  for(const a of amendments){
    const p=await amendmentProof(c,now,job,a.amendment_id,a.revision,a.decision_revision);
    if(!['signed','declined'].includes(p.source.status)&&(docs||!p.privateProof))items.push(p.source);
  }
  return {scope:docs?'available':'restricted',items};
}
export function registerPendingClaimSources(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/claim-pending-sources/:sourceKind/:id/:revision/:decisionRevision/:sha256',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),recordId=id(p.id),v=Number(p.revision),d=Number(p.decisionRevision);
    exact(req.query as V,[]);
    if(!positive(v)||String(v)!==p.revision||!Number.isSafeInteger(d)||d<0||d>2147483647||String(d)!==p.decisionRevision||!sha(p.sha256)||
      !['pending_supplement','unsigned_customer_change'].includes(p.sourceKind)||p.sourceKind==='pending_supplement'&&d!==0)return bad('Choose the exact pending evidence revision.');
    const result=await withScope(pool,context(req),async c=>{
      const {now,job}=await signedJobAccess(c,context(req),jobId);for(const g of ['finance:read',...claimGrants])requireGrant(now,g,job.branchId);
      const t=p.sourceKind==='pending_supplement'?await supplementProof(c,now,job,recordId,v):await amendmentProof(c,now,job,recordId,v,d);
      if(t.privateProof&&!now.grants.includes('documents:read'))throw new ApiError('FORBIDDEN',403,'Document access is required to view this evidence.');
      if(t.source.sha256!==p.sha256)return workpaperMissing();
      return {source:t.source,evidence:t.evidence};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
