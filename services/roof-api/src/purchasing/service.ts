import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {purchaseTerms,purchaseCalculation} from './calculation.js';
type V=Record<string,any>;
type Kind='vendor'|'order';
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
const invalid=(message:string):never=>fail('INVALID_PURCHASE',400,message);
const scope=(ctx:RequestContext)=>[ctx.tenantId,ctx.entityId];
function uuid(v:any):string{if(typeof v!=='string'||!uuidPattern.test(v))invalid('UUID required');return v.toLowerCase();}
function revision(v:any):number{if(!Number.isSafeInteger(v)||v<1)invalid('Positive revision required');return v;}
export function purchasingAccess(ctx:RequestContext){for(const g of ['purchasing:read','jobs:read','estimates:read','inspections:read','properties:read','customers:read'])requireGrant(ctx,g);}
const access=purchasingAccess;
export async function fetchPurchase(c:PoolClient,ctx:RequestContext,id:string,kind?:Kind,lock=false):Promise<V>{
 const r=(await c.query(`SELECT p.* FROM roof_ops.purchase_record p JOIN roof_ops.branch b ON b.tenant_id=p.tenant_id AND b.entity_id=p.entity_id AND b.id=p.branch_id WHERE p.id=$1 AND p.branch_id=ANY($2::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF p':''}`,[uuid(id),ctx.branchIds])).rows[0];
 if(!r||kind&&r.kind!==kind)fail('NOT_FOUND',404,'Purchasing record not found');return mapRow(r);
}
const fetch=fetchPurchase;
export async function assertCurrentPurchase(c:PoolClient,ctx:RequestContext,r:V){
 const s=await currentSource(c,ctx,{jobId:r.jobId,jobRevision:r.source.job.revision,vendorId:r.vendorId,vendorRevision:r.source.vendor.revision,estimateId:r.estimateId,sourceRevision:r.source.estimate.revision});
 if(stableJSON(s)!==stableJSON(r.source)||stableJSON(purchaseCalculation(s.estimate,r.data.terms))!==stableJSON(r.data.calculation))fail('SOURCE_CONFLICT',409,'Pinned purchasing source changed; explicitly revise and refresh');
 const v=(await c.query('SELECT * FROM roof_ops.purchase_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];
 if(!v||proposalHash(r)!==v.snapshot_sha256||stableJSON(r)!==stableJSON(v.snapshot))fail('PURCHASE_INTEGRITY',503,'Prepared purchase history differs');return v;
}
function vendorData(input:V){exact(input,['name','contact','email','phone','address','terms','state']);if(!['active','inactive'].includes(input.state))invalid('Vendor state required');const email=estimateText(input.email,254);if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))invalid('Valid vendor email required');return {name:estimateText(input.name,200,true),contact:estimateText(input.contact,200),email,phone:estimateText(input.phone,80),address:estimateText(input.address,1000,true),terms:estimateText(input.terms,2000,true),state:input.state};}
async function currentSource(c:PoolClient,ctx:RequestContext,p:V){
 const job=(await c.query('SELECT * FROM roof_ops.job WHERE id=$1 AND branch_id=ANY($2::uuid[]) FOR SHARE',[p.jobId,ctx.branchIds])).rows[0];
 if(!job)fail('NOT_FOUND',404,'Job not found');if(job.state==='archived'||job.revision!==p.jobRevision)fail('SOURCE_CONFLICT',409,'Review current job revision');
 const vendor=await fetch(c,ctx,p.vendorId,'vendor',true);
 if(vendor.state!=='active'||vendor.revision!==p.vendorRevision||vendor.branchId!==job.branch_id)fail('SOURCE_CONFLICT',409,'Select the current active vendor in this job branch');
 const e=(await c.query('SELECT * FROM roof_ops.estimate WHERE id=$1 FOR SHARE',[p.estimateId])).rows[0];
 if(!e||e.branch_id!==job.branch_id||e.customer_id!==job.customer_id||e.property_id!==job.property_id)fail('SOURCE_CONFLICT',409,'Estimate must match the job customer, property and branch');
 if(e.state!=='approved'||e.revision!==p.sourceRevision)fail('SOURCE_CONFLICT',409,'Select the current approved estimate revision');
 const v=(await c.query('SELECT * FROM roof_ops.estimate_version WHERE estimate_id=$1 AND number=$2',[p.estimateId,p.sourceRevision])).rows[0];
 if(!v||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(mapRow(e)))fail('PURCHASE_INTEGRITY',503,'Approved estimate history is inconsistent');
 const property=(await c.query('SELECT * FROM roof_ops.property WHERE id=$1 FOR SHARE',[job.property_id])).rows[0],customer=(await c.query('SELECT * FROM roof_ops.customer WHERE id=$1 FOR SHARE',[job.customer_id])).rows[0];
 if(!property||property.disabled_at||!customer||customer.disabled_at||property.customer_id!==job.customer_id)fail('SOURCE_CONFLICT',409,'Job customer/property is unavailable');
 const vv=(await c.query('SELECT * FROM roof_ops.purchase_version WHERE record_id=$1 AND number=$2',[vendor.id,vendor.revision])).rows[0];
 if(!vv||proposalHash(vendor)!==vv.snapshot_sha256||stableJSON(vendor)!==stableJSON(vv.snapshot))fail('PURCHASE_INTEGRITY',503,'Vendor history is inconsistent');
 return {job:mapRow(job),vendor,vendorVersionId:vv.id,estimate:v.snapshot,estimateVersionId:v.id,estimateSha256:v.snapshot_sha256,property:mapRow(property),customer:mapRow(customer)};
}
function sourceRequest(input:V){return {jobId:uuid(input.jobId),jobRevision:revision(input.jobRevision),vendorId:uuid(input.vendorId),vendorRevision:revision(input.vendorRevision),estimateId:uuid(input.estimateId),sourceRevision:revision(input.sourceRevision)};}
const sourceFields=['jobId','jobRevision','vendorId','vendorRevision','estimateId','sourceRevision'];
import {withPurchaseOrderNumbers} from './po-numbers.js';
export async function purchasingRead(pool:Pool,ctx:RequestContext,kind:Kind,mode:'list'|'get'|'versions',q:V={}){
 access(ctx);return withScope(pool,ctx,async c=>{
  if(mode==='get'){const record=await fetch(c,ctx,q.id,kind);const presentation=kind==='order'?(await withPurchaseOrderNumbers(c,[record],r=>r.id))[0]:record;return {...presentation,sha256:proposalHash(record)};}
  const limit=Number(q.limit??100);if(!Number.isInteger(limit)||limit<1||limit>100)invalid('Limit must be 1 to 100');
  if(mode==='versions'){await fetch(c,ctx,q.id,kind);const after=Number(q.afterVersion??0);if(!Number.isSafeInteger(after)||after<0)invalid('Invalid history cursor');const rows=(await c.query('SELECT * FROM roof_ops.purchase_version WHERE record_id=$1 AND number>$2 ORDER BY number LIMIT $3',[q.id,after,limit+1])).rows,records=rows.slice(0,limit).map(mapRow);return {records,nextVersion:rows.length>limit?records.at(-1)!.number:null};}
  if(q.afterId)uuid(q.afterId);const rows=(await c.query('SELECT p.* FROM roof_ops.purchase_record p JOIN roof_ops.branch b ON b.tenant_id=p.tenant_id AND b.entity_id=p.entity_id AND b.id=p.branch_id WHERE p.kind=$1 AND p.branch_id=ANY($2::uuid[]) AND b.disabled_at IS NULL AND($3::uuid IS NULL OR p.id>$3) ORDER BY p.id LIMIT $4',[kind,ctx.branchIds,q.afterId??null,limit+1])).rows,page=rows.slice(0,limit).map(mapRow);
  if(kind==='vendor')return {records:page,nextCursor:rows.length>limit?page.at(-1)!.id:null};
  const orders=await withPurchaseOrderNumbers(c,page,r=>r.id);
  const pending=new Set<string>();
  const references=new Map<string,string[]>();
  if(orders.length){
    const hits=await c.query<{purchase_id:string;reference:string;pending:boolean}>(`
      SELECT i.purchase_id,i.receipt->>'reference' AS reference,
        bool_or(i.state='sent' AND i.purchase_revision=p.revision AND p.state='prepared') AS pending
      FROM roof_ops.purchase_issue i JOIN roof_ops.purchase_record p ON
        (p.tenant_id,p.entity_id,p.id)=(i.tenant_id,i.entity_id,i.purchase_id)
      WHERE i.purchase_id=ANY($1::uuid[]) AND i.branch_id=ANY($2::uuid[])
        AND i.state IN ('sent','acknowledged') AND i.receipt->>'reference' IS NOT NULL
      GROUP BY i.purchase_id,i.receipt->>'reference' ORDER BY i.purchase_id,reference`,[orders.map(row=>row.id),ctx.branchIds]);
    for(const hit of hits.rows){
      if(hit.pending)pending.add(hit.purchase_id);
      const matches=references.get(hit.purchase_id)??[];
      matches.push(hit.reference);
      references.set(hit.purchase_id,matches);
    }
  }
  const records=orders.map(row=>({...row,supplierReferences:references.get(row.id)??[],awaitingSupplierConfirmation:pending.has(row.id)}));
  return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};
 });
}
export async function purchasingCommand(pool:Pool,ctx:RequestContext,kind:Kind,action:'create'|'update'|'submit'|'prepare'|'reject'|'revise',input:V,key:string,id?:string,expected?:number){
 access(ctx);const grant=kind==='vendor'?'purchasing:manage-vendors':action==='prepare'||action==='reject'?'purchasing:prepare':action==='submit'?'purchasing:submit':'purchasing:write';requireGrant(ctx,grant);
 if(typeof key!=='string'||key.trim()!==key||!key||key.length>180||/[\x00-\x1f\x7f]/.test(key))invalid('Stable Idempotency-Key required');if(action!=='create'){id=uuid(id);revision(expected);}
 let p:V;
 if(kind==='vendor'){if(!['create','update'].includes(action))invalid('Invalid vendor action');exact(input,action==='create'?['branchId','vendor']:['vendor']);p={...(action==='create'?{branchId:uuid(input.branchId)}:{}),vendor:vendorData(input.vendor)};}
 else if(['create','update'].includes(action)){exact(input,[...sourceFields,'terms']);p={...sourceRequest(input),terms:purchaseTerms(input.terms)};}
 else if(action==='prepare'){exact(input,['reason','sha256']);if(typeof input.sha256!=='string'||! /^[a-f0-9]{64}$/.test(input.sha256))invalid('Exact reviewed snapshot hash required');p={reason:estimateText(input.reason,2000,true),sha256:input.sha256};}
 else{exact(input,['reason']);p={reason:estimateText(input.reason,2000,true)};}
 const hash=proposalHash({kind,action,id:id??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const identity=[...scope(ctx),ctx.subject,key];await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['purchasing',...identity])]);
  const receipt=(await c.query('SELECT * FROM roof_ops.purchase_receipt WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(receipt){const r=await fetch(c,ctx,receipt.record_id,kind);requireGrant(ctx,grant,r.branchId);if(receipt.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for different purchasing input');return {result:receipt.response,replayed:true};}
  let r:V|undefined=action==='create'?undefined:await fetch(c,ctx,id!,kind,true),branchId=r?.branchId;
  if(r){requireGrant(ctx,grant,branchId);if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Purchasing record changed; refresh');}
  let state=r?.state,data=r?.data,source=r?.source??{},jobId=r?.jobId??null,estimateId=r?.estimateId??null,vendorId=r?.vendorId??null,sourceVersionId=r?.sourceVersionId??null,preparedBy=r?.preparedBy??ctx.subject,reviewedBy:string|null=null,reviewNotes='';
  if(kind==='vendor'){branchId=branchId??p.branchId;data=p.vendor;state=p.vendor.state;preparedBy=ctx.subject;}
  else if(['create','update'].includes(action)){
   if(r&&r.state!=='draft')fail('PURCHASE_FROZEN',409,'Revise this frozen preparation before editing');
   source=await currentSource(c,ctx,p);branchId=source.job.branchId;data={terms:p.terms,calculation:purchaseCalculation(source.estimate,p.terms)};state='draft';jobId=p.jobId;estimateId=p.estimateId;vendorId=p.vendorId;sourceVersionId=source.estimateVersionId;preparedBy=r&&stableJSON(r.source)===stableJSON(source)&&stableJSON(r.data)===stableJSON(data)?r.preparedBy:ctx.subject;
   if(r&&r.branchId!==branchId)fail('SOURCE_CONFLICT',409,'A revision must retain its original branch');
  }else if(action==='revise'||action==='reject'){
   if((await c.query("SELECT id FROM roof_ops.purchase_issue WHERE purchase_id=$1 AND state<>'cancelled' LIMIT 1",[r!.id])).rowCount)fail('ISSUANCE_ACTIVE',409,'Cancel an undispatched authorization before revising; dispatched orders require a separate supplier change');
   if(action==='reject'?r!.state!=='in_review':!['in_review','prepared'].includes(r!.state))fail('INVALID_STATE',409,'Invalid preparation state');state='draft';reviewNotes=p.reason;
  }else{
   if(r!.state!==(action==='submit'?'draft':'in_review'))fail('INVALID_STATE',409,'Invalid preparation state');
   const s=await currentSource(c,ctx,{jobId,jobRevision:source.job.revision,vendorId,vendorRevision:source.vendor.revision,estimateId,sourceRevision:source.estimate.revision});
   if(stableJSON(s)!==stableJSON(source)||stableJSON(purchaseCalculation(s.estimate,data.terms))!==stableJSON(data.calculation))fail('SOURCE_CONFLICT',409,'Pinned job, vendor, customer, property or estimate changed; revise and refresh sources');
   if(action==='prepare'){if(ctx.subject===preparedBy)fail('SEPARATE_REVIEWER_REQUIRED',403,'A different user must prepare this reviewed draft');if(proposalHash(r)!==p.sha256)fail('PREVIEW_CONFLICT',409,'Acknowledge the exact reviewed purchasing snapshot');state='prepared';reviewedBy=ctx.subject;reviewNotes=p.reason;}else state='in_review';
  }
  requireGrant(ctx,grant,branchId);const b=(await c.query('SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[branchId])).rows[0];if(!b)fail('NOT_FOUND',404,'Branch unavailable');
  const recordId=r?.id??randomUUID();
  if(!r)await c.query('INSERT INTO roof_ops.purchase_record(tenant_id,entity_id,id,branch_id,kind,state,data,source,job_id,estimate_id,vendor_id,source_version_id,prepared_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1)',[...scope(ctx),recordId,branchId,kind,state,data,source,jobId,estimateId,vendorId,sourceVersionId,preparedBy]);
  else await c.query('UPDATE roof_ops.purchase_record SET state=$2,data=$3,source=$4,job_id=$5,estimate_id=$6,vendor_id=$7,source_version_id=$8,prepared_by=$9,reviewed_by=$10,review_notes=$11,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[recordId,state,data,source,jobId,estimateId,vendorId,sourceVersionId,preparedBy,reviewedBy,reviewNotes]);
  const after=await fetch(c,ctx,recordId,kind),versionId=randomUUID(),result={record:after,versionId};
  await c.query('INSERT INTO roof_ops.purchase_version(tenant_id,entity_id,id,record_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...scope(ctx),versionId,recordId,after.revision,action,p.reason??'',ctx.subject,ctx.requestId,after,proposalHash(after)]);
  await c.query('INSERT INTO roof_ops.purchase_receipt(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,hash,recordId,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as any).code))continue;throw safeDatabaseError(e);}
}
export async function scopedPurchasingManifest(c:PoolClient,ctx:RequestContext){
 access(ctx);requireGrant(ctx,'purchasing:export');const records=(await c.query('SELECT * FROM roof_ops.purchase_record WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[ctx.branchIds])).rows,versions=(await c.query('SELECT v.* FROM roof_ops.purchase_version v JOIN roof_ops.purchase_record p ON p.id=v.record_id AND p.tenant_id=v.tenant_id AND p.entity_id=v.entity_id WHERE p.branch_id=ANY($1::uuid[]) ORDER BY v.record_id,v.number',[ctx.branchIds])).rows,receipts=(await c.query('SELECT r.* FROM roof_ops.purchase_receipt r JOIN roof_ops.purchase_record p ON p.id=r.record_id AND p.tenant_id=r.tenant_id AND p.entity_id=r.entity_id WHERE p.branch_id=ANY($1::uuid[]) ORDER BY r.subject,r.key',[ctx.branchIds])).rows;
 const bad=()=>fail('PURCHASE_INTEGRITY',503,'Purchasing history or source integrity failed');
 for(const r of records){const vs=versions.filter(v=>v.record_id===r.id);if(vs.length!==r.revision||vs.some((v,i)=>v.number!==i+1)||stableJSON(vs.at(-1)?.snapshot)!==stableJSON(mapRow(r)))bad();}
 for(const v of versions){const s=v.snapshot;if(proposalHash(s)!==v.snapshot_sha256)bad();if(s.kind==='order'){
  if(stableJSON(purchaseCalculation(s.source.estimate,s.data.terms))!==stableJSON(s.data.calculation))bad();
  const ev=(await c.query('SELECT * FROM roof_ops.estimate_version WHERE id=$1',[s.sourceVersionId])).rows[0],vv=versions.find(x=>x.id===s.source.vendorVersionId);
  if(!ev||ev.snapshot.state!=='approved'||ev.snapshot_sha256!==s.source.estimateSha256||proposalHash(ev.snapshot)!==ev.snapshot_sha256||stableJSON(ev.snapshot)!==stableJSON(s.source.estimate)||!vv||stableJSON(vv.snapshot)!==stableJSON(s.source.vendor))bad();
 }}
 const seen=new Set();for(const r of receipts){const v=versions.find(v=>v.id===r.response?.versionId);if(!v||seen.has(v.id)||v.record_id!==r.record_id||v.actor!==r.subject||stableJSON(v.snapshot)!==stableJSON(r.response.record))bad();seen.add(v.id);}if(seen.size!==versions.length)bad();
 const orderNumbers=await withPurchaseOrderNumbers(c,records.filter(r=>r.kind==='order').map(r=>({purchaseId:String(r.id)})),r=>r.purchaseId);
 return {records,versions,receipts,orderNumbers};
}
export async function purchasingManifest(pool:Pool,ctx:RequestContext){return withScope(pool,ctx,c=>scopedPurchasingManifest(c,ctx),true);}
