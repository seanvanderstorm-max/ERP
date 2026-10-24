import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash,proposalPresentation,normalizeContent,emptyContent,unresolvedContent,templates} from './presentation.js';
type V=Record<string,any>;
const scope=(ctx:RequestContext)=>[ctx.tenantId,ctx.entityId];
function invalid(s:string):never{throw new ApiError('INVALID_REQUEST',400,s);}
function uuid(v:any){if(typeof v!=='string'||!uuidPattern.test(v))invalid('UUID required');return v.toLowerCase();}
function revision(v:any){if(!Number.isSafeInteger(v)||v<1)invalid('Positive revision required');return Number(v);}
function access(ctx:RequestContext){for(const g of ['proposals:read','estimates:read','inspections:read','customers:read','properties:read'])requireGrant(ctx,g);}
const join=`FROM roof_ops.proposal p JOIN roof_ops.branch b ON b.tenant_id=p.tenant_id AND b.entity_id=p.entity_id AND b.id=p.branch_id JOIN roof_ops.estimate e ON e.tenant_id=p.tenant_id AND e.entity_id=p.entity_id AND e.id=p.estimate_id JOIN roof_ops.customer cu ON cu.tenant_id=p.tenant_id AND cu.entity_id=p.entity_id AND cu.id=p.customer_id JOIN roof_ops.property pr ON pr.tenant_id=p.tenant_id AND pr.entity_id=p.entity_id AND pr.id=p.property_id`;
const metadata=',e.revision AS current_source_revision,e.state AS current_source_state,cu.revision AS current_customer_revision,pr.revision AS current_property_revision';
async function fetchProposal(c:PoolClient,ctx:RequestContext,id:string,lock=false,current=false):Promise<V>{
 const r=(await c.query(`SELECT p.*${current?metadata:''} ${join} WHERE p.tenant_id=$1 AND p.entity_id=$2 AND p.id=$3 AND p.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF p':''}`,[...scope(ctx),uuid(id),ctx.branchIds])).rows[0];if(!r)throw new ApiError('NOT_FOUND',404,'Proposal not found');return mapRow(r);
}
async function source(c:PoolClient,ctx:RequestContext,id:string,number:number){
 const e=(await c.query(`SELECT e.* FROM roof_ops.estimate e JOIN roof_ops.branch b ON b.tenant_id=e.tenant_id AND b.entity_id=e.entity_id AND b.id=e.branch_id WHERE e.id=$1 AND e.branch_id=ANY($2::uuid[]) AND b.disabled_at IS NULL FOR SHARE OF e`,[uuid(id),ctx.branchIds])).rows[0];
 if(!e)throw new ApiError('NOT_FOUND',404,'Estimate not found');if(e.state!=='approved')throw new ApiError('ESTIMATE_NOT_APPROVED',422,'Choose a currently approved estimate');if(e.revision!==number)throw new ApiError('SOURCE_CONFLICT',409,'Estimate changed; choose its current approved revision');
 const version=(await c.query('SELECT * FROM roof_ops.estimate_version WHERE estimate_id=$1 AND number=$2',[id,number])).rows[0];
 if(!version||proposalHash(version.snapshot)!==version.snapshot_sha256||stableJSON(mapRow(e))!==stableJSON(version.snapshot))throw new ApiError('PROPOSAL_INTEGRITY',503,'Approved estimate evidence is unavailable or inconsistent');
 const cu=(await c.query('SELECT * FROM roof_ops.customer WHERE id=$1 FOR SHARE',[e.customer_id])).rows[0],pr=(await c.query('SELECT * FROM roof_ops.property WHERE id=$1 FOR SHARE',[e.property_id])).rows[0];
 if(!cu||!pr||cu.disabled_at||pr.disabled_at||pr.customer_id!==cu.id)throw new ApiError('SOURCE_UNAVAILABLE',422,'Review active customer and property records first');
 return {versionId:version.id,sha256:version.snapshot_sha256,estimate:mapRow(e),snapshot:{estimate:version.snapshot,customerRevision:cu.revision,propertyRevision:pr.revision,customer:{displayName:cu.display_name},property:{addressLine1:pr.address_line1,city:pr.city,stateCode:pr.state_code,postalCode:pr.postal_code}}};
}
export async function proposalRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions'|'preview'|'templates',query:V={}){
 access(ctx);if(kind==='templates')return {records:structuredClone(templates)};
 return withScope(pool,ctx,async c=>{
  if(kind==='get')return fetchProposal(c,ctx,query.id,false,true);
  if(kind==='preview'){const r=await fetchProposal(c,ctx,query.id);const p=proposalPresentation(r);if(proposalHash(p)!==r.presentationSha256||stableJSON(p)!==stableJSON(r.presentation))throw new ApiError('PROPOSAL_INTEGRITY',503,'Retained proposal preview is inconsistent');return {presentation:r.presentation,sha256:r.presentationSha256,revision:r.revision,state:r.state,unresolved:unresolvedContent(r.content)};}
  const limit=Number(query.limit??100);if(!Number.isSafeInteger(limit)||limit<1||limit>100)invalid('Limit must be 1 to 100');
  if(kind==='versions'){await fetchProposal(c,ctx,query.id);const after=Number(query.afterVersion??0);if(!Number.isSafeInteger(after)||after<0)invalid('Invalid version cursor');const rows=(await c.query('SELECT * FROM roof_ops.proposal_version WHERE proposal_id=$1 AND number>$2 ORDER BY number LIMIT $3',[query.id,after,limit+1])).rows,records=rows.slice(0,limit).map(mapRow);return {records,nextVersion:rows.length>limit?records.at(-1)!.number:null};}
  if(query.afterId)uuid(query.afterId);const rows=(await c.query(`SELECT p.*${metadata} ${join} WHERE p.branch_id=ANY($1::uuid[]) AND b.disabled_at IS NULL AND($2::uuid IS NULL OR p.id>$2) ORDER BY p.id LIMIT $3`,[ctx.branchIds,query.afterId??null,limit+1])).rows,records=rows.slice(0,limit).map(mapRow);return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};
 });
}
export async function proposalCommand(pool:Pool,ctx:RequestContext,action:'create'|'update'|'submit'|'prepare'|'reject'|'revise'|'rebase',input:V,key:string,id?:string,expected?:number){
 access(ctx);const grant=action==='create'?'proposals:create':['prepare','reject'].includes(action)?'proposals:prepare':action==='submit'?'proposals:submit':'proposals:update';requireGrant(ctx,grant);
 if(typeof key!=='string'||!key.trim()||key.trim()!==key||key.length>200||/[\x00-\x1f\x7f]/.test(key))invalid('Valid Idempotency-Key required');if(action!=='create'){id=uuid(id);revision(expected);}
 let p:V;
 if(action==='create'){exact(input,['title','estimateId','sourceRevision']);p={title:estimateText(input.title,200,true),estimateId:uuid(input.estimateId),sourceRevision:revision(input.sourceRevision)};}
 else if(action==='update'){exact(input,['title','content']);p={title:estimateText(input.title,200,true),content:normalizeContent(input.content)};}
 else if(action==='prepare'){exact(input,['notes','presentationSha256']);if(typeof input.presentationSha256!=='string'||! /^[a-f0-9]{64}$/.test(input.presentationSha256))invalid('Exact preview acknowledgment required');p={notes:estimateText(input.notes,4000,true),presentationSha256:input.presentationSha256};}
 else if(action==='rebase'){exact(input,['sourceRevision','reason']);p={sourceRevision:revision(input.sourceRevision),reason:estimateText(input.reason,4000,true)};}
 else{exact(input,['reason']);p={reason:estimateText(input.reason,4000,true)};}
 const requestHash=proposalHash({action,id:id??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const identity=[...scope(ctx),ctx.subject,key];await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['proposal',...identity])]);
  const receipt=(await c.query('SELECT * FROM roof_ops.proposal_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND key=$4',identity)).rows[0];
  if(receipt){const r=await fetchProposal(c,ctx,receipt.proposal_id);requireGrant(ctx,grant,r.branchId);if(receipt.request_hash!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key used for different input');return {result:receipt.response,replayed:true};}
  let r:V,after:V;
  if(action==='create'){
   const s=await source(c,ctx,p.estimateId,p.sourceRevision),e=s.estimate;requireGrant(ctx,grant,String(e.branchId));
   r={title:p.title,content:emptyContent(),sourceSnapshot:s.snapshot};const presentation=proposalPresentation(r),newId=randomUUID();
   await c.query(`INSERT INTO roof_ops.proposal(tenant_id,entity_id,id,estimate_id,lead_id,branch_id,customer_id,property_id,source_version_id,source_revision,source_sha256,source_snapshot,title,state,content,presentation,presentation_sha256,prepared_by,created_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'draft',$14,$15,$16,$17,$17,1)`,[...scope(ctx),newId,e.id,e.leadId,e.branchId,e.customerId,e.propertyId,s.versionId,p.sourceRevision,s.sha256,s.snapshot,p.title,r.content,presentation,proposalHash(presentation),ctx.subject]);after=await fetchProposal(c,ctx,newId);
  }else{
   r=await fetchProposal(c,ctx,id!,true);requireGrant(ctx,grant,r.branchId);if(r.revision!==expected)throw new ApiError('REVISION_CONFLICT',409,'Proposal changed; refresh and review');let change:V={};
   if(['update','rebase'].includes(action)){
    if(r.state!=='draft')throw new ApiError('PROPOSAL_FROZEN',409,'Revise before changing this proposal');
    if(action==='update'){const changed=p.title!==r.title||stableJSON(p.content)!==stableJSON(r.content);change={title:p.title,content:p.content,prepared_by:changed?ctx.subject:r.preparedBy};}
    else{const s=await source(c,ctx,r.estimateId,p.sourceRevision),changed=s.versionId!==r.sourceVersionId||s.sha256!==r.sourceSha256||stableJSON(s.snapshot)!==stableJSON(r.sourceSnapshot);change={source_version_id:s.versionId,source_revision:p.sourceRevision,source_sha256:s.sha256,source_snapshot:s.snapshot,prepared_by:changed?ctx.subject:r.preparedBy};}
    const merged={...r,...(change.source_snapshot?{sourceSnapshot:change.source_snapshot}:{}),...(change.content?{content:change.content,title:change.title}:{})},presentation=proposalPresentation(merged);change={...change,presentation,presentation_sha256:proposalHash(presentation),reviewed_by:null,review_notes:''};
   }else if(action==='revise'||action==='reject'){
    if(action==='reject'?r.state!=='in_review':!['in_review','prepared'].includes(r.state))throw new ApiError('INVALID_STATE',409,'Proposal is not in the required workflow state');change={state:'draft',reviewed_by:null,review_notes:action==='reject'?p.reason:''};
   }else{
    if(r.state!==(action==='submit'?'draft':'in_review'))throw new ApiError('INVALID_STATE',409,'Proposal is not in the required workflow state');
    const s=await source(c,ctx,r.estimateId,r.sourceRevision);if(stableJSON(s.snapshot)!==stableJSON(r.sourceSnapshot))throw new ApiError('SOURCE_CONFLICT',409,'Customer or property changed; explicitly refresh draft sources');
    if(unresolvedContent(r.content).length)throw new ApiError('PROPOSAL_INCOMPLETE',422,'Record issuer, scope, exclusions, alternatives decision, dates and payment terms before review');
    const presentation=proposalPresentation(r);if(proposalHash(presentation)!==r.presentationSha256||stableJSON(presentation)!==stableJSON(r.presentation))throw new ApiError('PROPOSAL_INTEGRITY',503,'Retained preview differs from its source');
    if(action==='prepare'){
     if(ctx.subject===r.preparedBy)throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'A different user must prepare the reviewed proposal');
     if(p.presentationSha256!==r.presentationSha256)throw new ApiError('PREVIEW_CONFLICT',409,'Review and acknowledge the exact retained preview');
     change={state:'prepared',reviewed_by:ctx.subject,review_notes:p.notes};
    }else change={state:'in_review',reviewed_by:null,review_notes:''};
   }
   const entries=Object.entries(change);await c.query(`UPDATE roof_ops.proposal SET ${entries.map(([k],i)=>k+'=$'+(i+4)).join(',')},revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3`,[...scope(ctx),r.id,...entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v)]);after=await fetchProposal(c,ctx,r.id);
  }
  const versionId=randomUUID();await c.query('INSERT INTO roof_ops.proposal_version(tenant_id,entity_id,id,proposal_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...scope(ctx),versionId,after.id,after.revision,action,p.reason??p.notes??'',ctx.subject,ctx.requestId,after,proposalHash(after)]);
  const result={record:after,versionId};await c.query('INSERT INTO roof_ops.proposal_receipt(tenant_id,entity_id,subject,key,request_hash,proposal_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,requestHash,after.id,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as any).code))continue;throw safeDatabaseError(e);}
}
export async function scopedProposalManifest(c:PoolClient,ctx:RequestContext){
 access(ctx);requireGrant(ctx,'proposals:export');const proposals=(await c.query('SELECT * FROM roof_ops.proposal WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[ctx.branchIds])).rows;
 const versions=(await c.query('SELECT v.* FROM roof_ops.proposal_version v JOIN roof_ops.proposal p ON p.tenant_id=v.tenant_id AND p.entity_id=v.entity_id AND p.id=v.proposal_id WHERE p.branch_id=ANY($1::uuid[]) ORDER BY v.proposal_id,v.number',[ctx.branchIds])).rows;
 const fail=():never=>{throw new ApiError('PROPOSAL_INTEGRITY',503,'Proposal source, presentation, history or receipt integrity failed');};
 for(const v of versions){const s=v.snapshot,presentation=proposalPresentation(s);if(proposalHash(s)!==v.snapshot_sha256||proposalHash(presentation)!==s.presentationSha256||stableJSON(presentation)!==stableJSON(s.presentation)||proposalHash(s.sourceSnapshot.estimate)!==s.sourceSha256)fail();const e=(await c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.estimate_version WHERE id=$1 AND estimate_id=$2 AND number=$3',[s.sourceVersionId,s.estimateId,s.sourceRevision])).rows[0];if(!e||e.snapshot_sha256!==s.sourceSha256||stableJSON(e.snapshot)!==stableJSON(s.sourceSnapshot.estimate))fail();}
 for(const p of proposals){const list=versions.filter(v=>v.proposal_id===p.id);if(list.length!==p.revision||list.some((v,i)=>v.number!==i+1)||stableJSON(list.at(-1)?.snapshot)!==stableJSON(mapRow(p)))fail();}
 const receipts=(await c.query('SELECT r.* FROM roof_ops.proposal_receipt r JOIN roof_ops.proposal p ON p.tenant_id=r.tenant_id AND p.entity_id=r.entity_id AND p.id=r.proposal_id WHERE p.branch_id=ANY($1::uuid[]) ORDER BY r.subject,r.key',[ctx.branchIds])).rows;
 const seen=new Set();for(const r of receipts){const v=versions.find(v=>v.id===r.response?.versionId);if(!v||seen.has(v.id)||v.proposal_id!==r.proposal_id||v.actor!==r.subject||stableJSON(v.snapshot)!==stableJSON(r.response.record))fail();seen.add(v.id);}if(seen.size!==versions.length)fail();return {proposals,versions,receipts};
}
export async function proposalManifest(pool:Pool,ctx:RequestContext){return withScope(pool,ctx,c=>scopedProposalManifest(c,ctx),true);}
