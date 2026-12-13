import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,positive,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {issuanceReads} from '../purchasing/issuance.js';
import {supplierPayload} from '../purchasing/issuance-contract.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {workpaperCorrupt,workpaperMissing} from './contract-facts.js';
import {signedJobAccess} from './signed-job-base.js';

const zone='America/Chicago';
const equal=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
export const canReadNativeWipCommitments=(now:RequestContext)=>[...issuanceReads,'finance:read'].every(g=>now.grants.includes(g));

async function issueHistory(c:PoolClient,job:V,issueId:string,revision:number){
  const events=(await c.query(`SELECT e.*,p.snapshot AS order_snapshot,p.snapshot_sha256 AS order_sha
    FROM roof_ops.purchase_issue_event e JOIN roof_ops.purchase_issue i ON (i.tenant_id,i.entity_id,i.id)=(e.tenant_id,e.entity_id,e.issue_id)
    JOIN roof_ops.purchase_version p ON(p.tenant_id,p.entity_id,p.id,p.record_id)=(i.tenant_id,i.entity_id,i.purchase_version_id,i.purchase_id)
    WHERE e.issue_id=$1 AND e.number<=$2 AND i.branch_id=$3 AND p.snapshot->>'jobId'=$4 ORDER BY e.number`,[issueId,revision,job.branchId,job.id])).rows;
  if(!events.length||events.at(-1)!.number!==revision)return workpaperMissing();
  const first=events[0]!,p=first.order_snapshot,original=first.snapshot;
  if(first.action!=='authorize'||p.kind!=='order'||p.state!=='prepared'||p.preparedBy===p.reviewedBy||p.jobId!==job.id||p.source.job.customerId!==job.customerId||
    proposalHash(p)!==first.order_sha||p.branchId!==job.branchId||original.authorizedBy!==first.actor||[p.preparedBy,p.reviewedBy].includes(first.actor)||
    !original.authoritySnapshot?.synthetic||original.authoritySnapshot.memberId!==first.actor||original.authoritySnapshot.branchId!==job.branchId||
    BigInt(original.authoritySnapshot.limitCents)<BigInt(original.payload.document.totalCents)||original.adapter.mode!=='synthetic')return workpaperCorrupt();
  const expectedPayload=supplierPayload(p,issueId,original.payload.document.purchaseOrderNumber),expectedSha=proposalHash(expectedPayload);
  for(const [index,e] of events.entries()){
    const s=e.snapshot;
    if(s.id!==issueId||s.revision!==e.number||e.number!==index+1||s.branchId!==job.branchId||s.purchaseSha256!==first.order_sha||
      s.purchaseRevision!==p.revision||!equal(s.purchaseSnapshot,p)||s.payloadSha256!==expectedSha||!equal(s.payload,expectedPayload)||
      !equal(s.authoritySnapshot,original.authoritySnapshot)||!equal(s.adapter,original.adapter)||s.identity!==expectedPayload.identity||proposalHash(s)!==e.snapshot_sha256)
      return workpaperCorrupt();
    if(s.receipt&&(s.receipt.payloadSha256!==expectedSha||s.receipt.identity!==expectedPayload.identity||s.receipt.mode!=='synthetic'||s.receipt.provider!==s.adapter.provider))
      return workpaperCorrupt();
  }
  const command=(await c.query('SELECT subject,response FROM roof_ops.purchase_issue_receipt WHERE issue_id=$1 AND event_id=$2',[issueId,first.id])).rows;
  if(command.length!==1||command[0].subject!==first.actor||command[0].response.eventId!==first.id||!equal(command[0].response.issue,original))return workpaperCorrupt();
  return {events,first,latest:events.at(-1)!,order:p};
}
function commitmentLine(job:V,h:Awaited<ReturnType<typeof issueHistory>>,line:V){
  const {first,latest,order}=h,s=latest.snapshot,doc=s.payload.document;
  const evidence={orderTitle:doc.title,orderId:order.id,orderVersionId:s.purchaseVersionId,orderSha256:s.purchaseSha256,payloadSha256:s.payloadSha256,
    provider:s.adapter.provider,authorizedBy:s.authorizedBy,neededBy:doc.neededBy,quantity:line.quantity,unit:line.unit,unitCost:line.unitCost,
    orderSubtotalCents:doc.subtotalCents,orderTaxCents:doc.taxCents,orderChargeCents:doc.chargeCents,orderTotalCents:doc.totalCents,
    simulatorReceipt:s.receipt?{reference:s.receipt.reference,status:s.receipt.status,occurredAt:s.receipt.occurredAt}:null,
    eventHistory:h.events.map(e=>({id:e.id,revision:e.number,action:e.action,status:e.snapshot.state,occurredAt:e.created_at.toISOString(),sha256:e.snapshot_sha256}))};
  const data={id:s.id,sourceId:s.id,sourceKind:'native_purchase_issue',sourceSystem:'RoofUs',jobId:job.id,customerId:job.customerId,branchId:job.branchId,
    versionId:latest.id,revision:latest.number,lineKey:line.key,lineReference:line.key,vendorName:doc.vendor.name,reference:s.identity,
    description:line.label,category:'materials',commitmentDate:calendarDay(first.created_at.toISOString(),zone),status:s.state,
    economicKey:proposalHash(['roofus_supplier_simulation',s.id,line.key]),committedCents:line.costCents,remainingCents:null,
    remainingReason:'The supplier simulator does not establish an outstanding balance with a real vendor.',
    eligibleForForecast:false,provenance:'synthetic_supplier',privateProof:false,
    apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/native-commitments/'+s.id+'/revisions/'+latest.number+'/lines/'+encodeURIComponent(line.key)};
  return {source:{...data,sha256:proposalHash({data,evidence})},privateProof:false,evidence};
}
/** The installed issuer supports synthetic acknowledgments. Its snapshots are evidence of the simulation and never contribute to real outstanding obligations. */
export async function nativeWipCommitments(c:PoolClient,now:RequestContext,job:V,cutoff:string):Promise<{scope:'available'|'restricted';items:V[]}>{
  requireGrant(now,'finance:read',job.branchId);if(!canReadNativeWipCommitments(now))return {scope:'restricted',items:[]};
  const ids=(await c.query(`SELECT e.issue_id,max(e.number) AS revision FROM roof_ops.purchase_issue_event e
    JOIN roof_ops.purchase_issue i ON(i.tenant_id,i.entity_id,i.id)=(e.tenant_id,e.entity_id,e.issue_id)
    WHERE i.branch_id=$1 AND i.purchase_snapshot->>'jobId'=$2 AND (e.created_at AT TIME ZONE 'America/Chicago')::date<=$3::date GROUP BY e.issue_id ORDER BY e.issue_id`,
    [job.branchId,job.id,cutoff])).rows;
  const items:V[]=[];
  for(const row of ids){const h=await issueHistory(c,job,row.issue_id,row.revision);for(const line of h.latest.snapshot.payload.document.lines)items.push(commitmentLine(job,h,line).source);}
  return {scope:'available',items};
}
async function exactLine(c:PoolClient,job:V,issueId:string,revision:number,lineKey:string){
  const h=await issueHistory(c,job,issueId,revision),line=h.latest.snapshot.payload.document.lines.find((l:V)=>l.key===lineKey);
  if(!line)return workpaperMissing();return commitmentLine(job,h,line);
}
export async function historicalNativeWipCommitmentProof(c:PoolClient,job:V,pin:V):Promise<{source:V;privateProof:boolean}>{
  const {source,privateProof}=await exactLine(c,job,pin.sourceId,pin.revision,pin.lineKey);
  if(source.sha256!==pin.sha256||source.versionId!==pin.versionId)return workpaperCorrupt();return {source,privateProof};
}
export function registerNativeWipCommitments(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/native-commitments/:id/revisions/:revision/lines/:lineKey',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),issueId=id(p.id),revision=Number(p.revision);exact(req.query as V,[]);
    if(!positive(revision)||String(revision)!==p.revision||typeof p.lineKey!=='string'||!p.lineKey||p.lineKey.length>180)return bad('Choose the original purchase issue line and revision.');
    const result=await withScope(pool,context(req),async c=>{
      const {now,job}=await signedJobAccess(c,context(req),jobId);for(const g of ['finance:read',...issuanceReads])requireGrant(now,g,job.branchId);
      const {source,evidence}=await exactLine(c,job,issueId,revision,p.lineKey);return {source,evidence};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
