import {createHash,randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {bindTakeoff,unbindTakeoff,bindingAccess,preserveBindings,assertCurrentBindings,bindingStatus,verifyRetainedBindings,listTakeoffSources} from './quantity-bindings.js';
import {mapRow} from '../records/repository.js';
import {calculateEstimate,normalizeCommercial,exact,estimateText} from './calculation.js';
type Values=Record<string,any>;
const scope=(ctx:RequestContext)=>[ctx.tenantId,ctx.entityId];
const invalid=(s:string):never=>{throw new ApiError('INVALID_REQUEST',400,s);};
function uuid(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))invalid('UUID required');return String(v).toLowerCase();}
function revision(v:unknown){if(!Number.isSafeInteger(v)||Number(v)<1)invalid('Positive integer revision required');return Number(v);}
export const stableJSON=(v:any):string=>JSON.stringify(canonical(v));
function canonical(v:any):any{return Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;}
const hash=(v:any)=>createHash('sha256').update(stableJSON(v)).digest('hex');
function readAccess(ctx:RequestContext){requireGrant(ctx,'estimates:read');requireGrant(ctx,'inspections:read');}
async function fetchEstimate(c:PoolClient,ctx:RequestContext,id:string,lock=false,currentSource=false):Promise<Values>{
 const row=(await c.query(`SELECT e.*${currentSource?',i.revision AS current_source_revision,i.state AS current_source_state,i.review_outcome AS current_source_outcome':''} FROM roof_ops.estimate e JOIN roof_ops.branch b ON b.tenant_id=e.tenant_id AND b.entity_id=e.entity_id AND b.id=e.branch_id ${currentSource?'JOIN roof_ops.inspection i ON i.tenant_id=e.tenant_id AND i.entity_id=e.entity_id AND i.id=e.inspection_id':''} WHERE e.tenant_id=$1 AND e.entity_id=$2 AND e.id=$3 AND e.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF e':''}`,[...scope(ctx),uuid(id),ctx.branchIds])).rows[0];
 if(!row)throw new ApiError('NOT_FOUND',404,'Estimate not found');return mapRow(row);
}
async function source(c:PoolClient,ctx:RequestContext,id:string,number:number){
 const row=(await c.query(`SELECT i.* FROM roof_ops.inspection i JOIN roof_ops.branch b ON b.tenant_id=i.tenant_id AND b.entity_id=i.entity_id AND b.id=i.branch_id WHERE i.tenant_id=$1 AND i.entity_id=$2 AND i.id=$3 AND i.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL FOR SHARE OF i`,[...scope(ctx),uuid(id),ctx.branchIds])).rows[0];
 if(!row)throw new ApiError('NOT_FOUND',404,'Inspection not found');
 if(row.state!=='completed'||row.review_outcome!=='ready_for_estimate')throw new ApiError('INSPECTION_NOT_READY',422,'Complete an inspection review as ready for estimating first');
 if(row.revision!==number)throw new ApiError('SOURCE_CONFLICT',409,'Inspection source changed; review its current completed revision');
 const event=(await c.query("SELECT id,after_snapshot FROM roof_ops.inspection_history WHERE inspection_id=$1 AND action='complete' AND (after_snapshot->>'revision')::integer=$2",[id,number])).rows[0];
 if(!event)throw new ApiError('SOURCE_UNAVAILABLE',503,'Completed inspection evidence is unavailable');return {eventId:event.id,snapshot:event.after_snapshot,inspection:mapRow(row)};
}
const emptyCommercial=()=>({assemblies:[],discount:'0',taxPolicy:{status:'unresolved',ratePercent:null,reason:''}});
export async function estimateRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions'|'takeoff-sources',query:Values={}):Promise<Values>{
 readAccess(ctx);return withScope(pool,ctx,async c=>{
  if(kind==='get'){const r=await fetchEstimate(c,ctx,query.id,false,true);return {...r,bindingIssues:await bindingStatus(c,ctx,r)};}
  if(kind==='takeoff-sources'){const r=await fetchEstimate(c,ctx,query.id);return listTakeoffSources(c,ctx,r,query);}
  const limit=Number(query.limit??100);if(!Number.isInteger(limit)||limit<1||limit>100)invalid('Limit must be 1 to 100');
  if(kind==='versions'){
   await fetchEstimate(c,ctx,query.id);const after=Number(query.afterVersion??0);if(!Number.isSafeInteger(after)||after<0)invalid('Invalid version cursor');
   const rows=(await c.query('SELECT * FROM roof_ops.estimate_version WHERE estimate_id=$1 AND number>$2 ORDER BY number LIMIT $3',[query.id,after,limit+1])).rows;
   const records=rows.slice(0,limit).map(mapRow);return {records,nextVersion:rows.length>limit?records.at(-1)!.number:null};
  }
  if(query.afterId)uuid(query.afterId);
  const rows=(await c.query(`SELECT e.*,i.revision AS current_source_revision,i.state AS current_source_state,i.review_outcome AS current_source_outcome FROM roof_ops.estimate e JOIN roof_ops.branch b ON b.tenant_id=e.tenant_id AND b.entity_id=e.entity_id AND b.id=e.branch_id JOIN roof_ops.inspection i ON i.tenant_id=e.tenant_id AND i.entity_id=e.entity_id AND i.id=e.inspection_id WHERE e.branch_id=ANY($1::uuid[]) AND b.disabled_at IS NULL AND ($2::uuid IS NULL OR e.id>$2) ORDER BY e.id LIMIT $3`,[ctx.branchIds,query.afterId??null,limit+1])).rows;
  const records=rows.slice(0,limit).map(mapRow);return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};
 });
}
export async function previewEstimate(pool:Pool,ctx:RequestContext,id:string,expected:number,input:Values){
 readAccess(ctx);requireGrant(ctx,'estimates:update');revision(expected);exact(input,['commercial']);
 return withScope(pool,ctx,async c=>{const r=await fetchEstimate(c,ctx,id);requireGrant(ctx,'estimates:update',r.branchId);if(r.revision!==expected)throw new ApiError('REVISION_CONFLICT',409,'Estimate changed; refresh and review');if(r.state!=='draft')throw new ApiError('ESTIMATE_FROZEN',409,'Revise this estimate before changing commercial inputs');preserveBindings(r.commercial,input.commercial);return {totals:calculateEstimate(input.commercial,r.sourceSnapshot)};});
}
export async function estimateCommand(pool:Pool,ctx:RequestContext,action:'create'|'update'|'submit'|'approve'|'reject'|'revise'|'rebase'|'alternative'|'bind_takeoff'|'unbind_takeoff',input:Values,key:string,id?:string,expected?:number){
 const grant=['create','alternative'].includes(action)?'estimates:create':['approve','reject'].includes(action)?'estimates:approve':action==='submit'?'estimates:submit':'estimates:update';
 readAccess(ctx);requireGrant(ctx,grant);if(['bind_takeoff','unbind_takeoff'].includes(action))requireGrant(ctx,'estimates:bind-takeoff');if(action==='bind_takeoff')bindingAccess(ctx);if(typeof key!=='string'||!key.trim()||key.trim()!==key||key.length>200||/[\x00-\x1f\x7f]/.test(key))invalid('Valid Idempotency-Key required');
 if(action!=='create'){id=uuid(id);revision(expected);}
 let p:Values;
 if(action==='create'){exact(input,['title','inspectionId','sourceRevision','commercial'],['title','inspectionId','sourceRevision']);p={title:estimateText(input.title,200,true),inspectionId:uuid(input.inspectionId),sourceRevision:revision(input.sourceRevision),commercial:input.commercial??emptyCommercial()};}
 else if(action==='update'){exact(input,['title','commercial']);p={title:estimateText(input.title,200,true),commercial:input.commercial};}
 else if(action==='bind_takeoff'){exact(input,['lineKey','takeoffId','takeoffRevision','jobId','jobRevision','quantityKey','selection','targetUnit','wastePercent','reason']);p={lineKey:estimateText(input.lineKey,64,true),takeoffId:uuid(input.takeoffId),takeoffRevision:revision(input.takeoffRevision),jobId:uuid(input.jobId),jobRevision:revision(input.jobRevision),quantityKey:estimateText(input.quantityKey,64,true),selection:estimateText(input.selection,30,true),targetUnit:estimateText(input.targetUnit,30,true),wastePercent:estimateText(input.wastePercent,24,true),reason:estimateText(input.reason,4000,true)};}
 else if(action==='unbind_takeoff'){exact(input,['lineKey','reason']);p={lineKey:estimateText(input.lineKey,64,true),reason:estimateText(input.reason,4000,true)};}
 else if(action==='approve'){exact(input,['notes','acknowledgeLoss']);if(typeof input.acknowledgeLoss!=='boolean')invalid('Explicit loss acknowledgment flag required');p={notes:estimateText(input.notes,4000,true),acknowledgeLoss:input.acknowledgeLoss};}
 else if(action==='rebase'){exact(input,['sourceRevision','assemblies','reason']);p={sourceRevision:revision(input.sourceRevision),assemblies:input.assemblies,reason:estimateText(input.reason,4000,true)};}
 else if(action==='alternative'){exact(input,['title','reason']);p={title:estimateText(input.title,200,true),reason:estimateText(input.reason,4000,true)};}
 else{exact(input,['reason']);p={reason:estimateText(input.reason,4000,true)};}
 const requestHash=hash({action,id:id??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const identity=[...scope(ctx),ctx.subject,key];await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['estimate',...identity])]);
  const receipt=(await c.query('SELECT * FROM roof_ops.estimate_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND key=$4',identity)).rows[0];
  if(receipt){const r=await fetchEstimate(c,ctx,receipt.estimate_id);requireGrant(ctx,grant,r.branchId);if(receipt.request_hash!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key used for different input');return {result:receipt.response,replayed:true};}
  let before:Values|null=null,after:Values;
  if(action!=='create'){before=await fetchEstimate(c,ctx,id!,true);requireGrant(ctx,grant,before.branchId);if(before.revision!==expected)throw new ApiError('REVISION_CONFLICT',409,'Estimate changed; refresh and review');}
  if(action==='create'||action==='alternative'){
   const parent=before;
   const origin=parent?{eventId:parent.sourceEventId,snapshot:parent.sourceSnapshot,inspection:{id:parent.inspectionId,leadId:parent.leadId,branchId:parent.branchId,customerId:parent.customerId,propertyId:parent.propertyId}}:await source(c,ctx,p.inspectionId,p.sourceRevision);
   requireGrant(ctx,grant,origin.inspection.branchId);
   if(!parent)preserveBindings(undefined,p.commercial);
   const commercial=normalizeCommercial(parent?parent.commercial:p.commercial,origin.snapshot),totals=calculateEstimate(commercial,origin.snapshot),createdId=randomUUID();
   await c.query(`INSERT INTO roof_ops.estimate(tenant_id,entity_id,id,inspection_id,lead_id,branch_id,customer_id,property_id,source_event_id,source_revision,source_snapshot,parent_estimate_id,parent_revision,title,state,commercial,totals,prepared_by,created_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'draft',$15,$16,$17,$17,1)`,[...scope(ctx),createdId,origin.inspection.id,origin.inspection.leadId,origin.inspection.branchId,origin.inspection.customerId,origin.inspection.propertyId,origin.eventId,origin.snapshot.revision,origin.snapshot,parent?.id??null,parent?.revision??null,p.title,commercial,totals,ctx.subject]);
   after=await fetchEstimate(c,ctx,createdId);
  }else{
   const r=before!;let change:Values={};
   if(['bind_takeoff','unbind_takeoff'].includes(action)){
    if(r.state!=='draft')throw new ApiError('ESTIMATE_FROZEN',409,'Explicitly revise before changing quantity bindings');
    if(action==='bind_takeoff')await source(c,ctx,r.inspectionId,r.sourceRevision);
    const commercial=action==='bind_takeoff'?await bindTakeoff(c,ctx,r,p):unbindTakeoff(r,p),normalized=normalizeCommercial(commercial,r.sourceSnapshot);change={commercial:normalized,totals:calculateEstimate(normalized,r.sourceSnapshot),prepared_by:stableJSON(normalized)===stableJSON(r.commercial)?r.preparedBy:ctx.subject,approved_by:null,review_notes:''};
   }else if(['update','rebase'].includes(action)){
    if(r.state!=='draft')throw new ApiError('ESTIMATE_FROZEN',409,'Revise this estimate before changing commercial inputs');
    let commercial=p.commercial,snapshot=r.sourceSnapshot;
    if(action==='rebase'){
     if(p.sourceRevision<=r.sourceRevision)throw new ApiError('SOURCE_CONFLICT',409,'Choose a newer completed inspection revision');
     const origin=await source(c,ctx,r.inspectionId,p.sourceRevision);snapshot=origin.snapshot;commercial={...r.commercial,assemblies:p.assemblies};change={source_event_id:origin.eventId,source_revision:p.sourceRevision,source_snapshot:snapshot};
    }
    preserveBindings(r.commercial,commercial);
    const normalized=normalizeCommercial(commercial,snapshot),commercialChanged=action==='rebase'||stableJSON(normalized)!==stableJSON(r.commercial);change={...change,commercial:normalized,totals:calculateEstimate(normalized,snapshot),prepared_by:commercialChanged?ctx.subject:r.preparedBy,approved_by:null,review_notes:'',...(action==='update'?{title:p.title}:{})};
   }else if(action==='revise'){
    if(!['in_review','approved'].includes(r.state))throw new ApiError('INVALID_STATE',409,'Only reviewed or approved estimates need an explicit revision');change={state:'draft',approved_by:null,review_notes:''};
   }else if(action==='reject'){
    if(r.state!=='in_review')throw new ApiError('INVALID_STATE',409,'Only an estimate in review can be returned');change={state:'draft',approved_by:null,review_notes:p.reason};
   }else{
    const required=action==='submit'?'draft':'in_review';if(r.state!==required)throw new ApiError('INVALID_STATE',409,'Estimate is not in the required workflow state');
    await source(c,ctx,r.inspectionId,r.sourceRevision);
    await assertCurrentBindings(c,ctx,r);await verifyRetainedBindings(c,r);
    const totals=calculateEstimate(r.commercial,r.sourceSnapshot);if(totals.unresolved.length)throw new ApiError('ESTIMATE_INCOMPLETE',422,'Resolve quantities, price provenance and tax decisions before review');
    if(action==='submit')change={state:'in_review',approved_by:null,review_notes:'',totals};
    else{
     if(r.preparedBy===ctx.subject)throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted user must approve the commercial preparer’s estimate');
     if(BigInt(totals.grossProfitCents!)<0n&&!p.acknowledgeLoss)throw new ApiError('LOSS_REVIEW_REQUIRED',422,'Explicitly acknowledge the loss-making estimate before approval');
     change={state:'approved',approved_by:ctx.subject,review_notes:p.notes,totals};
    }
   }
   const entries=Object.entries(change);await c.query(`UPDATE roof_ops.estimate SET ${entries.map(([k],i)=>k+'=$'+(i+4)).join(',')},revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3`,[...scope(ctx),r.id,...entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v)]);after=await fetchEstimate(c,ctx,r.id);
  }
  const versionId=randomUUID();await c.query('INSERT INTO roof_ops.estimate_version(tenant_id,entity_id,id,estimate_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...scope(ctx),versionId,after.id,after.revision,action,p.reason??p.notes??'',ctx.subject,ctx.requestId,after,hash(after)]);
  const result={record:after,versionId};await c.query('INSERT INTO roof_ops.estimate_receipt(tenant_id,entity_id,subject,key,request_hash,estimate_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,requestHash,after.id,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40P01','40001'].includes((e as any).code))continue;throw safeDatabaseError(e);}
}
export async function scopedEstimateManifest(c:PoolClient,ctx:RequestContext){
 readAccess(ctx);requireGrant(ctx,'estimates:export');
 const estimates=(await c.query('SELECT * FROM roof_ops.estimate WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[ctx.branchIds])).rows;
 const versions=(await c.query('SELECT v.* FROM roof_ops.estimate_version v JOIN roof_ops.estimate e ON e.tenant_id=v.tenant_id AND e.entity_id=v.entity_id AND e.id=v.estimate_id WHERE e.branch_id=ANY($1::uuid[]) ORDER BY v.estimate_id,v.number',[ctx.branchIds])).rows;
 for(const v of versions){await verifyRetainedBindings(c,v.snapshot);if(hash(v.snapshot)!==v.snapshot_sha256||stableJSON(calculateEstimate(v.snapshot.commercial,v.snapshot.sourceSnapshot))!==stableJSON(v.snapshot.totals))throw new ApiError('ESTIMATE_INTEGRITY',503,'Estimate version integrity or calculation check failed');}
 for(const e of estimates){const retained=versions.filter(v=>v.estimate_id===e.id),v=retained.at(-1);if(retained.length!==e.revision||retained.some((v,index)=>v.number!==index+1)||!v||stableJSON(mapRow(e))!==stableJSON(v.snapshot))throw new ApiError('ESTIMATE_INTEGRITY',503,'Estimate history is incomplete or differs from its current record');}
 const receipts=(await c.query('SELECT r.* FROM roof_ops.estimate_receipt r JOIN roof_ops.estimate e ON e.tenant_id=r.tenant_id AND e.entity_id=r.entity_id AND e.id=r.estimate_id WHERE e.branch_id=ANY($1::uuid[]) ORDER BY r.subject,r.key',[ctx.branchIds])).rows;
 const byId=new Map(versions.map(v=>[v.id,v])),seen=new Set();
 for(const r of receipts){const v=byId.get(r.response?.versionId);if(!v||v.estimate_id!==r.estimate_id||v.actor!==r.subject||seen.has(v.id)||stableJSON(v.snapshot)!==stableJSON(r.response.record))throw new ApiError('ESTIMATE_INTEGRITY',503,'Estimate receipt does not match its retained version');seen.add(v.id);}
 if(seen.size!==versions.length)throw new ApiError('ESTIMATE_INTEGRITY',503,'Estimate version receipt is missing');
 return {estimates,versions,receipts};
}
export async function estimateManifest(pool:Pool,ctx:RequestContext){return withScope(pool,ctx,c=>scopedEstimateManifest(c,ctx),true);}
