import {randomUUID,createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow,getRecord} from '../records/repository.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {cancelPendingProcessing,hasPendingProcessing} from './processing-store.js';
import {cancelPendingExtraction} from '../extraction/store.js';
import {normalizeTakeoff,calculateTakeoff} from './calculation.js';
type V=Record<string,any>;
const scope=(ctx:RequestContext)=>[ctx.tenantId,ctx.entityId];
const fail=(code:string,status:number,message:string):never=>{throw new ApiError(code,status,message);};
function uuid(v:any){if(typeof v!=='string'||!uuidPattern.test(v))fail('INVALID_REQUEST',400,'UUID required');return v.toLowerCase();}
function revision(v:any){if(!Number.isSafeInteger(v)||v<1)fail('INVALID_REQUEST',400,'Positive revision required');return Number(v);}
function access(ctx:RequestContext){for(const g of ['takeoffs:read','jobs:read','documents:read','properties:read'])requireGrant(ctx,g);}
async function fetchTakeoff(c:PoolClient,ctx:RequestContext,id:string,lock=false):Promise<V>{const row=(await c.query(`SELECT x.* FROM roof_ops.takeoff x JOIN roof_ops.branch b ON b.tenant_id=x.tenant_id AND b.entity_id=x.entity_id AND b.id=x.branch_id WHERE x.id=$1 AND x.branch_id=ANY($2::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF x':''}`,[uuid(id),ctx.branchIds])).rows[0];if(!row)fail('NOT_FOUND',404,'Takeoff not found');return mapRow(row);}
async function source(c:PoolClient,ctx:RequestContext,jobId:string,documentId:string,versionId:string){
 await getRecord(c,ctx,'jobs',uuid(jobId));
 // Serialize with document uploads/retirement, which lock the owner job first.
 await c.query('SELECT id FROM roof_ops.job WHERE id=$1 FOR UPDATE',[jobId]);
 // Re-read after acquiring the lock: a job can be archived while we waited.
 const job:V=await getRecord(c,ctx,'jobs',jobId);
 const d=(await c.query('SELECT * FROM roof_ops.document WHERE id=$1 AND job_id=$2 AND retired_at IS NULL FOR SHARE',[uuid(documentId),job.id])).rows[0];if(!d)fail('SOURCE_UNAVAILABLE',409,'Choose a retained document owned by this job');
 const v=(await c.query('SELECT * FROM roof_ops.document_version WHERE id=$1 AND document_id=$2',[uuid(versionId),d.id])).rows[0];if(!v)fail('NOT_FOUND',404,'Source document version not found');
 return {job,document:d,version:v,snapshot:{documentId:d.id,versionId:v.id,number:v.number,documentRevision:d.revision,filename:v.filename,mediaType:v.media_type,byteLength:v.byte_length,sha256:v.sha256,scanState:v.scan_state,scanEngine:v.scan_engine}};
}
async function preflight(c:PoolClient,ctx:RequestContext,r:V){
 const s=await source(c,ctx,r.jobId,r.documentId,r.sourceVersionId);
 if(s.job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs do not accept takeoff review');
 if(s.document.revision!==r.sourceSnapshot.documentRevision||s.version.number!==s.document.revision||stableJSON(s.snapshot)!==stableJSON(r.sourceSnapshot))fail('SOURCE_CONFLICT',409,'Source changed; explicitly revise to the latest document version');
 if(s.version.scan_state!=='clean')fail('DOCUMENT_QUARANTINED',409,'Source has not passed the configured scanner');
 if(!['application/pdf','image/png','image/jpeg'].includes(s.version.media_type))fail('UNSUPPORTED_SOURCE',422,'Unsupported source type');
 const bytes=(await c.query('SELECT bytes FROM roof_ops.document_content WHERE id=$1',[s.version.object_id])).rows[0]?.bytes;
 if(!Buffer.isBuffer(bytes)||bytes.length!==s.version.byte_length||createHash('sha256').update(bytes).digest('hex')!==s.version.sha256)fail('CONTENT_INTEGRITY',503,'Private source integrity check failed');
 return s;
}
function handoff(r:V){return {schema:'reviewed-takeoff-handoff-v1',takeoffId:r.id,takeoffRevision:r.revision,jobId:r.jobId,propertyId:r.propertyId,source:r.sourceSnapshot,assumptions:{locator:r.input.locator,scale:r.input.scale,scaleBasis:r.input.scaleBasis,limitations:r.input.limitations,...(r.input.geometry?{geometry:{schema:r.input.geometry.schema,unit:r.input.geometry.unit,calibration:r.input.geometry.calibration}}:{})},resultSha256:r.resultSha256,reviewedBy:r.reviewedBy,reviewNotes:r.reviewNotes,fieldVerified:false,financialEffect:'none',usage:'Explicit estimator selection required. Quantities with waste already include waste; do not add it twice. Does not update estimates, contracts or jobs.',quantities:r.result.lines};}
// Shared transactional boundary for explicitly authorized estimating commands.
export async function reviewedTakeoffForEstimate(c:PoolClient,ctx:RequestContext,id:string,expected:number){
 access(ctx);const r=await fetchTakeoff(c,ctx,id,true);if(r.revision!==expected)fail('TAKEOFF_SOURCE_CONFLICT',409,'Takeoff changed; select its current reviewed version');if(r.state!=='reviewed')fail('REVIEW_REQUIRED',409,'Select an independently reviewed takeoff');await preflight(c,ctx,r);
 const version=(await c.query('SELECT * FROM roof_ops.takeoff_version WHERE takeoff_id=$1 AND number=$2',[r.id,r.revision])).rows[0];if(!version||proposalHash(version.snapshot)!==version.snapshot_sha256||stableJSON(version.snapshot)!==stableJSON(r)||proposalHash(calculateTakeoff(r.input))!==r.resultSha256||proposalHash(r.result)!==r.resultSha256)fail('TAKEOFF_INTEGRITY',503,'Reviewed takeoff evidence cannot be reproduced');return {record:r,version};
}
export async function takeoffRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions'|'handoff',q:V={}):Promise<V>{access(ctx);return withScope(pool,ctx,async c=>{
 if(kind==='list'){const limit=Number(q.limit??100);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');if(q.afterId)uuid(q.afterId);const rows=(await c.query('SELECT x.* FROM roof_ops.takeoff x JOIN roof_ops.branch b ON b.tenant_id=x.tenant_id AND b.entity_id=x.entity_id AND b.id=x.branch_id WHERE x.branch_id=ANY($1::uuid[]) AND b.disabled_at IS NULL AND($2::uuid IS NULL OR x.id>$2) ORDER BY x.id LIMIT $3',[ctx.branchIds,q.afterId??null,limit+1])).rows,records=rows.slice(0,limit).map(mapRow);return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};}
 const r=await fetchTakeoff(c,ctx,q.id,kind==='handoff');
 if(kind==='versions'){const after=Number(q.afterVersion??0),limit=Number(q.limit??100);if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Invalid version cursor');const rows=(await c.query('SELECT * FROM roof_ops.takeoff_version WHERE takeoff_id=$1 AND number>$2 ORDER BY number LIMIT $3',[r.id,after,limit+1])).rows,records=rows.slice(0,limit).map(mapRow);return {records,nextVersion:rows.length>limit?records.at(-1)!.number:null};}
 if(kind==='handoff'){requireGrant(ctx,'takeoffs:export',r.branchId);if(r.state!=='reviewed')fail('REVIEW_REQUIRED',409,'Independent review required before estimating handoff');await preflight(c,ctx,r);if(proposalHash(calculateTakeoff(r.input))!==r.resultSha256||proposalHash(r.result)!==r.resultSha256)fail('TAKEOFF_INTEGRITY',503,'Takeoff result integrity failed');const artifact=handoff(r);return {artifact,sha256:proposalHash(artifact)};}
 let sourceIssue:string|null=null;try{await preflight(c,ctx,r);}catch(e){if(e instanceof ApiError)sourceIssue=e.code;else throw e;}return {...r,sourceIssue};
 });}
export async function takeoffCommand(pool:Pool,ctx:RequestContext,action:'create'|'revise'|'process'|'review',input:V,key:string,id?:string,expected?:number){
 access(ctx);const grant='takeoffs:'+(action==='revise'?'update':action);requireGrant(ctx,grant);
 if(typeof key!=='string'||!key.trim()||key!==key.trim()||key.length>200||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Valid Idempotency-Key required');
 if(action!=='create'){id=uuid(id);revision(expected);}let p:V;
 if(action==='create'||action==='revise'){exact(input,action==='create'?['title','jobId','documentId','sourceVersionId','input','reason']:['title','documentId','sourceVersionId','input','reason']);p={title:estimateText(input.title,200,true),...(action==='create'?{jobId:uuid(input.jobId)}:{}),documentId:uuid(input.documentId),sourceVersionId:uuid(input.sourceVersionId),input:normalizeTakeoff(input.input),reason:estimateText(input.reason,4000,true)};}
 else if(action==='review'){exact(input,['resultSha256','notes']);if(typeof input.resultSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.resultSha256))fail('INVALID_REQUEST',400,'Exact result hash required');p={resultSha256:input.resultSha256,notes:estimateText(input.notes,4000,true)};}
 else{exact(input,['reason']);p={reason:estimateText(input.reason,4000,true)};}
 const hash=proposalHash({action,id:id??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['takeoff',...scope(ctx),ctx.subject,key])]);const receipt=(await c.query('SELECT * FROM roof_ops.takeoff_receipt WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(receipt){const r=await fetchTakeoff(c,ctx,receipt.takeoff_id);requireGrant(ctx,grant,r.branchId);if(receipt.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for different input');return {result:receipt.response,replayed:true};}
  let after:V;
  if(action==='create'){
   const s=await source(c,ctx,p.jobId,p.documentId,p.sourceVersionId);requireGrant(ctx,grant,s.job.branchId);if(s.job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs do not accept takeoffs');
   const newId=randomUUID();await c.query("INSERT INTO roof_ops.takeoff(tenant_id,entity_id,id,job_id,branch_id,customer_id,property_id,title,document_id,source_version_id,source_snapshot,input,state,prepared_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'intake',$13,1)",[...scope(ctx),newId,s.job.id,s.job.branchId,s.job.customerId,s.job.propertyId,p.title,p.documentId,p.sourceVersionId,s.snapshot,p.input,ctx.subject]);after=await fetchTakeoff(c,ctx,newId);
  }else{
   const r=await fetchTakeoff(c,ctx,id!,true);requireGrant(ctx,grant,r.branchId);if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Takeoff changed; refresh and review');let change:V;
   if(action==='revise'){await cancelPendingExtraction(c,ctx,r.id);await cancelPendingProcessing(c,ctx,r.id,'Takeoff explicitly revised; prior processing fenced');const s=await source(c,ctx,r.jobId,p.documentId,p.sourceVersionId);if(s.job.state==='archived')fail('JOB_ARCHIVED',409,'Archived jobs do not accept revisions');const inputsChanged=stableJSON(p.input)!==stableJSON(r.input)||stableJSON(s.snapshot)!==stableJSON(r.sourceSnapshot);change={title:p.title,document_id:p.documentId,source_version_id:p.sourceVersionId,source_snapshot:s.snapshot,input:p.input,state:'intake',result:null,result_sha256:null,failure:null,attempts:0,prepared_by:inputsChanged?ctx.subject:r.preparedBy,reviewed_by:null,review_notes:''};}
   else if(action==='process'){
    if(await hasPendingProcessing(c,r.id))fail('PROCESSING_ACTIVE',409,'Durable work is active; cancel it or wait for completion');
    if(!['intake','failed'].includes(r.state)||r.attempts>=3)fail('INVALID_STATE',409,'Process intake/failed packages up to three times; then explicitly revise');
    try{await preflight(c,ctx,r);const result=calculateTakeoff(r.input);change={state:'review_ready',result,result_sha256:proposalHash(result),failure:null,attempts:r.attempts+1};}
    catch(e){if(!(e instanceof ApiError))throw e;change={state:'failed',result:null,result_sha256:null,failure:e.code,attempts:r.attempts+1};}
   }else{
    if(r.state!=='review_ready')fail('INVALID_STATE',409,'Process quantities before review');if(r.preparedBy===ctx.subject)fail('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted user must review these inputs and assumptions');await preflight(c,ctx,r);const result=calculateTakeoff(r.input);if(proposalHash(result)!==r.resultSha256||proposalHash(r.result)!==r.resultSha256)fail('TAKEOFF_INTEGRITY',503,'Result no longer matches retained inputs');if(p.resultSha256!==r.resultSha256)fail('EVIDENCE_CONFLICT',409,'Review the exact calculated result');change={state:'reviewed',reviewed_by:ctx.subject,review_notes:p.notes};
   }
   const entries=Object.entries(change);await c.query('UPDATE roof_ops.takeoff SET '+entries.map(([k],i)=>k+'=$'+(i+2)).join(',')+',revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[r.id,...entries.map(([,v])=>v)]);after=await fetchTakeoff(c,ctx,r.id);
  }
  const versionId=randomUUID();await c.query('INSERT INTO roof_ops.takeoff_version(tenant_id,entity_id,id,takeoff_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...scope(ctx),versionId,after.id,after.revision,action,p.reason??p.notes,ctx.subject,ctx.requestId,after,proposalHash(after)]);const result={record:after,versionId};await c.query('INSERT INTO roof_ops.takeoff_receipt(tenant_id,entity_id,subject,key,request_hash,takeoff_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...scope(ctx),ctx.subject,key,hash,after.id,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as any).code))continue;throw safeDatabaseError(e);}
}
export async function scopedTakeoffManifest(c:PoolClient,ctx:RequestContext){
 access(ctx);requireGrant(ctx,'takeoffs:export');const takeoffs=(await c.query('SELECT * FROM roof_ops.takeoff WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[ctx.branchIds])).rows,versions=(await c.query('SELECT v.* FROM roof_ops.takeoff_version v JOIN roof_ops.takeoff x ON x.tenant_id=v.tenant_id AND x.entity_id=v.entity_id AND x.id=v.takeoff_id WHERE x.branch_id=ANY($1::uuid[]) ORDER BY v.takeoff_id,v.number',[ctx.branchIds])).rows;
 const bad=():never=>fail('TAKEOFF_INTEGRITY',503,'Takeoff source, calculation, history or receipt integrity failed');
 for(const v of versions){const r=v.snapshot;if(proposalHash(r)!==v.snapshot_sha256)bad();const s=(await c.query('SELECT v.*,d.job_id FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id WHERE v.id=$1',[r.sourceVersionId])).rows[0];if(!s||s.job_id!==r.jobId||s.document_id!==r.documentId)bad();const expectedSource={documentId:s.document_id,versionId:s.id,number:s.number,documentRevision:r.sourceSnapshot.documentRevision,filename:s.filename,mediaType:s.media_type,byteLength:s.byte_length,sha256:s.sha256,scanState:s.scan_state,scanEngine:s.scan_engine};if(!Number.isSafeInteger(expectedSource.documentRevision)||expectedSource.documentRevision<s.number||stableJSON(expectedSource)!==stableJSON(r.sourceSnapshot))bad();const bytes=(await c.query('SELECT bytes FROM roof_ops.document_content WHERE id=$1',[s.object_id])).rows[0]?.bytes;if(!Buffer.isBuffer(bytes)||bytes.length!==s.byte_length||createHash('sha256').update(bytes).digest('hex')!==s.sha256)bad();if(r.result&&(s.scan_state!=='clean'||proposalHash(calculateTakeoff(r.input))!==r.resultSha256||proposalHash(r.result)!==r.resultSha256))bad();if(r.state==='reviewed'&&(!r.reviewedBy||r.reviewedBy===r.preparedBy))bad();}
 for(const r of takeoffs){const h=versions.filter(v=>v.takeoff_id===r.id);if(h.length!==r.revision||h.some((v,i)=>v.number!==i+1)||stableJSON(h.at(-1)?.snapshot)!==stableJSON(mapRow(r)))bad();}
 const receipts=(await c.query('SELECT r.* FROM roof_ops.takeoff_receipt r JOIN roof_ops.takeoff x ON x.tenant_id=r.tenant_id AND x.entity_id=r.entity_id AND x.id=r.takeoff_id WHERE x.branch_id=ANY($1::uuid[]) ORDER BY r.subject,r.key',[ctx.branchIds])).rows;
 for(const r of receipts){const v=versions.find(v=>v.id===r.response.versionId);if(!v||stableJSON(v.snapshot)!==stableJSON(r.response.record))bad();}
 if(receipts.length!==versions.length)bad();return {takeoffs,versions,receipts,sha256:proposalHash({takeoffs,versions,receipts})};
}
export const takeoffManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedTakeoffManifest(c,ctx),true);

export {access as takeoffAccess,fetchTakeoff,preflight};

// Explicit extraction candidate adoption shares the caller's transaction and never approves quantities.
export async function adoptExtractionInput(c:PoolClient,ctx:RequestContext,r:V,input:V,reason:string,taskId:string){
 access(ctx);requireGrant(ctx,'takeoffs:update',r.branchId);await preflight(c,ctx,r);await cancelPendingProcessing(c,ctx,r.id,'Explicit extraction candidate adoption superseded pending calculation');await cancelPendingExtraction(c,ctx,r.id);
 const normalized=normalizeTakeoff(input);await c.query("UPDATE roof_ops.takeoff SET input=$2,state='intake',result=NULL,result_sha256=NULL,failure=NULL,attempts=0,prepared_by=$3,reviewed_by=NULL,review_notes='',revision=revision+1,updated_at=clock_timestamp() WHERE id=$1",[r.id,normalized,ctx.subject]);const after=await fetchTakeoff(c,ctx,r.id),versionId=randomUUID();await c.query("INSERT INTO roof_ops.takeoff_version(tenant_id,entity_id,id,takeoff_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,'revise',$6,$7,$8,$9,$10)",[...scope(ctx),versionId,r.id,after.revision,'Extraction candidate '+taskId+': '+reason,ctx.subject,ctx.requestId,after,proposalHash(after)]);const result={record:after,versionId};await c.query('INSERT INTO roof_ops.takeoff_receipt(tenant_id,entity_id,subject,key,request_hash,takeoff_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...scope(ctx),ctx.subject,'extraction-adopt:'+taskId,proposalHash({taskId,input:normalized,expected:r.revision,reason}),r.id,result]);return result;
}
