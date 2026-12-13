import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {uuidPattern} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {ApiError} from '../domain/errors.js';
import {identityMember,identityRetained,identityVisibility,validateAppliedResponse} from './service.js';
type V=Record<string,any>;
const bad=():never=>{throw new ApiError('JOB_IDENTITY_REQUEST_INTEGRITY',503,'Retained identity request history is inconsistent');};
export async function scopedJobIdentityManifest(c:PoolClient,ctx:RequestContext,recordId?:string){
 // Older recovery callers without this capability remain compatible only
 // when the entity contains no identity requests.
 if(!(await c.query('SELECT 1 FROM roof_ops.job_identity_request LIMIT 1')).rowCount){
  const records:any[]=[],versions:any[]=[],commands:any[]=[];return {records,versions,commands,sha256:proposalHash({records,versions,commands})};
 }
 const now=await identityMember(c,ctx,'job-identity:read',false);
 const filter=`JOIN roof_ops.branch a ON a.tenant_id=r.tenant_id AND a.entity_id=r.entity_id AND a.id=r.source_branch_id AND a.disabled_at IS NULL
  JOIN roof_ops.branch b ON b.tenant_id=r.tenant_id AND b.entity_id=r.entity_id AND b.id=r.target_branch_id AND b.disabled_at IS NULL
  WHERE r.source_branch_id=ANY($1::uuid[]) AND r.target_branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR r.id=$2)`;
 const args=[now.branchIds,recordId??null];
 const records=(await c.query('SELECT r.* FROM roof_ops.job_identity_request r '+filter+' ORDER BY r.id',args)).rows;
 const versions=(await c.query('SELECT v.* FROM roof_ops.job_identity_request_version v JOIN roof_ops.job_identity_request r ON r.tenant_id=v.tenant_id AND r.entity_id=v.entity_id AND r.id=v.record_id '+filter+' ORDER BY v.record_id,v.number',args)).rows;
 const commands=(await c.query('SELECT d.* FROM roof_ops.job_identity_request_command d JOIN roof_ops.job_identity_request r ON r.tenant_id=d.tenant_id AND r.entity_id=d.entity_id AND r.id=d.record_id '+filter+' ORDER BY d.subject,d.key',args)).rows;
 for(const raw of records){
  const r=mapRow(raw) as V,h=versions.filter(v=>v.record_id===r.id);await identityVisibility(c,now,r,false);await identityRetained(c,r);
  const job=(await c.query('SELECT revision,branch_id,customer_id,property_id FROM roof_ops.job WHERE id=$1',[r.jobId])).rows[0];
  if(!job)bad();
  if(h.length!==r.revision||h.some((v,i)=>v.number!==i+1)||stableJSON(h.at(-1)?.snapshot)!==stableJSON(r))bad();
  let prior:V|null=null;
  for(const v of h){
   const s=v.snapshot;
   if(proposalHash(s)!==v.snapshot_sha256||s.id!==r.id||s.revision!==v.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||
    s.jobId!==r.jobId||s.sourceBranchId!==s.source?.branchId||s.targetBranchId!==s.target?.branchId||
    !Number.isSafeInteger(s.source?.revision)||s.source.revision<1||s.source.revision>job.revision||
    stableJSON(Object.keys(s.source??{}).sort())!==stableJSON(['branchId','customerId','propertyId','revision'])||
    stableJSON(Object.keys(s.target??{}).sort())!==stableJSON(['branchId','customerId','propertyId'])||
    !['branchId','customerId','propertyId'].every(k=>typeof s.source[k]==='string'&&uuidPattern.test(s.source[k])&&s.source[k]===s.source[k].toLowerCase()&&typeof s.target[k]==='string'&&uuidPattern.test(s.target[k])&&s.target[k]===s.target[k].toLowerCase())||
    s.source.revision===job.revision&&(s.source.branchId!==job.branch_id||s.source.customerId!==job.customer_id||s.source.propertyId!==job.property_id)||
    !['allowed_at_check','retained_dependency'].includes(s.advisory)||
    !s.reason||s.reason!==s.reason.trim()||s.reason.length>4000||s.preparedBy!==h[0].actor)bad();
   if(prior&&['source','target','reason','advisory','preparedBy','jobId','sourceBranchId','targetBranchId'].some(k=>stableJSON(s[k])!==stableJSON(prior![k])))bad();
   const expected=v.action==='create'?'draft':v.action==='submit'?'in_review':v.action==='review'?'reviewed':v.action==='reject'?'rejected':v.action==='withdraw'?'withdrawn':v.action==='apply'?'applied':null;
   if(!expected||s.state!==expected||(v.action==='create')!==(v.number===1))bad();
   if(prior&&((v.action==='submit'&&prior.state!=='draft')||(['review','reject'].includes(v.action)&&prior.state!=='in_review')||(v.action==='withdraw'&&!['draft','in_review'].includes(prior.state))||(v.action==='apply'&&(prior.state!=='reviewed'||s.reviewedBy!==prior.reviewedBy||s.reviewNotes!==prior.reviewNotes||s.advisory!=='allowed_at_check'))))bad();
   if(['review','reject'].includes(v.action)&&(s.reviewedBy!==v.actor||s.reviewedBy===s.preparedBy||s.reviewNotes!==v.reason))bad();
   if(['create','submit','withdraw'].includes(v.action)&&s.reviewedBy!==null)bad();
   prior=s;
  }
 }
 const seen=new Set<string>();
 for(const cmd of commands){
  const v=versions.find(v=>v.id===cmd.response?.versionId),previous=v&&versions.find(x=>x.record_id===v.record_id&&x.number===v.number-1);
  if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad();
  const s=v.snapshot,p=v.action==='create'?{jobId:s.jobId,jobRevision:s.source.revision,target:s.target,reason:v.reason}:['review','apply'].includes(v.action)?{reason:v.reason,sha256:proposalHash(previous?.snapshot)}:{reason:v.reason};
  if(v.action==='apply')await validateAppliedResponse(c,cmd.response,v);
  const expected=proposalHash({action:v.action,recordId:v.action==='create'?null:v.record_id,expected:v.action==='create'?null:v.number-1,p});
  if(cmd.request_hash!==expected)bad();seen.add(v.id);
 }
 if(seen.size!==versions.length)bad();
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};
}
export const jobIdentityManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedJobIdentityManifest(c,ctx),true);
