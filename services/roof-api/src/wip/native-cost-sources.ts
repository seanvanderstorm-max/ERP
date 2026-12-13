import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,positive,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {amount,costCalculation,normalizeCost} from '../job-costs/calculation.js';
import {costRetained} from '../job-costs/packet.js';
import {costAccess} from '../job-costs/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {workpaperCorrupt,workpaperMissing} from './contract-facts.js';
import {signedJobAccess} from './signed-job-base.js';

export function nativeCostEconomicKey(vendor:string,reference:string,lineReference:string,evidenceKind:string){
  const parts=[vendor,reference,lineReference,evidenceKind].map(x=>x.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase());
  return proposalHash(parts);
}
export function canReadNativeWipCosts(now:RequestContext){
  try{costAccess(now);requireGrant(now,'finance:read');return true;}
  catch(error){if(error instanceof ApiError&&error.code==='FORBIDDEN')return false;throw error;}
}
const equal=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);

async function checkedVersion(c:PoolClient,job:V,recordId:string,revision:number){
  const row=(await c.query(`SELECT v.*,old.snapshot_sha256 AS submitted_sha,old.snapshot AS submitted
    FROM roof_ops.cost_version v JOIN roof_ops.cost_record r ON(r.tenant_id,r.entity_id,r.id)=(v.tenant_id,v.entity_id,v.record_id)
    LEFT JOIN roof_ops.cost_version old ON(old.tenant_id,old.entity_id,old.record_id,old.number)=(v.tenant_id,v.entity_id,v.record_id,v.number-1)
    WHERE v.record_id=$1 AND v.number=$2 AND r.job_id=$3 AND r.branch_id=$4 AND r.kind='source' AND v.action='accept'`,[recordId,revision,job.id,job.branchId])).rows[0];
  if(!row)return workpaperMissing();
  const s=row.snapshot,p=s.packet;
  if(proposalHash(s)!==row.snapshot_sha256||s.id!==recordId||s.kind!=='source'||s.jobId!==job.id||s.branchId!==job.branchId||p.job.id!==job.id||
    p.job.customerId!==job.customerId||s.revision!==revision||s.effectiveRevision!==revision||s.state!=='accepted'||s.reviewedBy!==row.actor||s.reviewedBy===s.preparedBy||
    !row.submitted||row.submitted.state!=='in_review'||row.submitted_sha!==proposalHash(row.submitted)||!equal(row.submitted.data,s.data)||!equal(row.submitted.packet,p)||
    !equal(normalizeCost('source',s.data),s.data)||!equal(costCalculation('source',s.data,p),p.calculation))return workpaperCorrupt();
  const command=(await c.query("SELECT subject,request_hash,response FROM roof_ops.cost_command WHERE record_id=$1 AND response->>'versionId'=$2",[recordId,row.id])).rows;
  if(command.length!==1||command[0].subject!==row.actor||!equal(command[0].response.record,s)||
    command[0].request_hash!==proposalHash({action:'accept',id:recordId,expected:revision-1,p:{reason:s.reviewNotes,sha256:row.submitted_sha}}))return workpaperCorrupt();
  const vendor=(await c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.purchase_version WHERE id=$1 AND record_id=$2',[p.vendor.versionId,s.data.vendorId])).rows[0];
  if(!vendor||p.vendor.id!==s.data.vendorId||vendor.snapshot_sha256!==p.vendor.sha256||!equal(vendor.snapshot,p.vendor.snapshot)||proposalHash(vendor.snapshot)!==p.vendor.sha256||
    vendor.snapshot.branchId!==job.branchId||vendor.snapshot.kind!=='vendor'||p.documents.length!==s.data.documents.length||!p.documents.length)return workpaperCorrupt();
  for(const [i,d] of p.documents.entries()){
    if(d.documentId!==s.data.documents[i].documentId||d.versionId!==s.data.documents[i].versionId)return workpaperCorrupt();
    await verifyPrivateEvidence(c,job.id,{...d,kind:'job_document'},false);
  }
  const dates:V[]=[];
  for(const r of p.operational){
    if(!['receipt','field'].includes(r.kind))continue;
    const table=r.kind==='receipt'?'material_receipt_version':'field_version',pin=r.effective;
    const saved=(await c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.'+table+' WHERE id=$1 AND record_id=$2',[pin.versionId,r.id])).rows[0];
    if(!saved||saved.snapshot_sha256!==pin.sha256||proposalHash(saved.snapshot)!==pin.sha256||!equal(pin.snapshot,saved.snapshot)||saved.snapshot.jobId!==job.id)return workpaperCorrupt();
    const data=saved.snapshot.data;
    dates.push({kind:r.kind,date:r.kind==='receipt'?data.deliveredOn:data.fieldDate,id:r.id,versionId:pin.versionId,sha256:pin.sha256,
      lineKeys:r.kind==='receipt'?data.lines.filter((l:V)=>Number(l.received)>0).map((l:V)=>l.key):[]});
  }
  return {row,s,dates};
}
function lineProof(job:V,version:Awaited<ReturnType<typeof checkedVersion>>,line:V){
  const {s,row,dates}=version,d=s.data,p=s.packet,sign=d.evidenceKind==='credit'?-1n:1n,vendorName=p.vendor.snapshot.data.name;
  const events=dates.filter(v=>v.kind==='field'||d.issueId&&line.purchaseLineKey&&v.lineKeys.includes(line.purchaseLineKey));
  const workDays=new Set(events.filter(v=>v.kind==='field').map(v=>v.date)),deliveryDays=new Set(events.filter(v=>v.kind==='receipt').map(v=>v.date));
  const evidence={documents:p.documents,operationalDates:events,reviewedBy:s.reviewedBy,preparedBy:s.preparedBy,reviewedAt:row.created_at.toISOString(),
    reviewNote:s.reviewNotes,components:{baseCents:line.baseCents,taxCents:line.taxCents,freightCents:line.freightCents,discountCents:line.discountCents},
    vendorVersionId:p.vendor.versionId,vendorSha256:p.vendor.sha256,versionSha256:row.snapshot_sha256};
  const data={sourceKind:'native_cost',id:s.id,sourceId:s.id,jobId:job.id,customerId:job.customerId,branchId:job.branchId,revision:row.number,versionId:row.id,
    vendorId:d.vendorId,vendorName,reference:d.reference,lineKey:line.key,lineReference:line.key,description:line.description,category:line.category,evidenceKind:d.evidenceKind,
    amountCents:String(sign*amount(line)),disputedCents:String(sign*BigInt(line.disputedCents)),accountingDate:d.accountingDate,
    serviceDate:d.lines.length===1&&workDays.size===1?[...workDays][0]:null,deliveryDate:deliveryDays.size===1?[...deliveryDays][0]:null,
    economicKey:nativeCostEconomicKey(vendorName,d.reference,line.key,d.evidenceKind),bookStatus:'unconfirmed',privateProof:true,
    apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/native-cost-sources/'+s.id+'/revisions/'+row.number+'/lines/'+encodeURIComponent(line.key)};
  return {source:{...data,sha256:proposalHash({data,evidence})},evidence,privateProof:true};
}
async function dateWindowCosts(c:PoolClient,now:RequestContext,job:V,through:string,after:string|null):Promise<{scope:'available'|'restricted';items:V[]}>{
  requireGrant(now,'finance:read',job.branchId);if(!canReadNativeWipCosts(now))return {scope:'restricted',items:[]};
  const rows=(await c.query("SELECT * FROM roof_ops.cost_record WHERE job_id=$1 AND branch_id=$2 AND kind='source' AND effective_revision IS NOT NULL ORDER BY id",[job.id,job.branchId])).rows;
  const items:V[]=[];
  for(const row of rows){
    const retained=await costRetained(c,mapRow(row));if(!retained.effective)return workpaperCorrupt();
    const day=retained.effective.snapshot.data.accountingDate;
    if(day>through||after!==null&&day<=after)continue;
    const v=await checkedVersion(c,job,row.id,row.effective_revision);
    for(const line of v.s.data.lines)items.push(lineProof(job,v,line).source);
  }
  return {scope:'available',items};
}
/** Allocations, preparation packets and shadow journals describe these same invoice lines. Each accepted line is selectable exactly once. */
export function nativeWipCosts(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  return dateWindowCosts(c,now,job,cutoff,null);
}
/** Preserve all later-dated reports until the controller has reconciled the recorded service dates across sources. */
export function nativeWipCostsAfter(c:PoolClient,now:RequestContext,job:V,cutoff:string,through:string){
  return dateWindowCosts(c,now,job,through,cutoff);
}
async function exactCost(c:PoolClient,job:V,recordId:string,revision:number,lineKey:string){
  const v=await checkedVersion(c,job,recordId,revision),line=v.s.data.lines.find((l:V)=>l.key===lineKey);
  if(!line)return workpaperMissing();return lineProof(job,v,line);
}
export async function historicalNativeWipCostProof(c:PoolClient,job:V,pin:V):Promise<{source:V;privateProof:boolean}>{
  const value=await exactCost(c,job,pin.sourceId,pin.revision,pin.lineKey);
  if(value.source.sha256!==pin.sha256||value.source.versionId!==pin.versionId)return workpaperCorrupt();
  return {source:value.source,privateProof:value.privateProof};
}
export async function historicalNativeWipCost(c:PoolClient,job:V,pin:V):Promise<V>{return (await historicalNativeWipCostProof(c,job,pin)).source;}
export function registerNativeWipCosts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/native-cost-sources/:id/revisions/:revision/lines/:lineKey',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),recordId=id(p.id),v=Number(p.revision);exact(req.query as V,[]);
    if(!positive(v)||String(v)!==p.revision||!/^[-A-Za-z0-9_]{1,64}$/.test(p.lineKey))return bad('Choose a valid accepted invoice revision and line.');
    const result=await withScope(pool,context(req),async c=>{
      const {now,job}=await signedJobAccess(c,context(req),jobId);requireGrant(now,'finance:read',job.branchId);costAccess(now);
      const {source,evidence}=await exactCost(c,job,recordId,v,p.lineKey);return {source,evidence};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
