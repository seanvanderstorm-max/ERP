import {createHash,randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {stableJSON} from '../estimates/service.js';

export const MAX_DOCUMENT_BYTES=5*1024*1024;
export const MAX_CSV_DOCUMENT_BYTES=1024*1024;
type ScanState='clean'|'quarantined'|'rejected';
export interface DocumentScanner {name:string;qualificationIdentity?:string|null;scan(bytes:Buffer,mediaType:string):Promise<ScanState>}
export type ScannerStatus='available'|'unavailable'|'unconfigured';
export type ScannerQualification={status:ScannerStatus;identity:string|null};
export interface PrivateDocumentObjectRef {
  tenantId:string;
  entityId:string;
  objectId:string;
  key:string;
}
/** Build the only object key shape allowed for tenant-owned document content. */
export function privateDocumentObjectRef(scope:Pick<RequestContext,'tenantId'|'entityId'>,objectId:string):PrivateDocumentObjectRef{
  if(!scope||!uuidPattern.test(scope.tenantId)||!uuidPattern.test(scope.entityId)||!uuidPattern.test(objectId))
    throw new ApiError('CONTENT_INTEGRITY',503,'Private document storage scope is invalid');
  const tenantId=scope.tenantId.toLowerCase(),entityId=scope.entityId.toLowerCase(),canonicalObjectId=objectId.toLowerCase();
  return Object.freeze({tenantId,entityId,objectId:canonicalObjectId,
    key:`v1/tenants/${tenantId}/entities/${entityId}/document-content/${canonicalObjectId}`});
}
// The initial adapter remains transactional in PostgreSQL. A remote object adapter must use ref.key
// and define a separate commit/recovery contract before it can be activated.
export interface DocumentContentStore {
  put(client:PoolClient,ref:PrivateDocumentObjectRef,bytes:Buffer):Promise<void>;
  get(client:PoolClient,ref:PrivateDocumentObjectRef):Promise<Buffer>;
}
export type DocumentOptions={scanner?:DocumentScanner;store?:DocumentContentStore};
export const postgresContentStore:DocumentContentStore={
  async put(c,ref,bytes){await c.query('INSERT INTO roof_ops.document_content(tenant_id,entity_id,id,bytes) VALUES($1,$2,$3,$4)',[ref.tenantId,ref.entityId,ref.objectId,bytes]);},
  async get(c,ref){const row=(await c.query('SELECT bytes FROM roof_ops.document_content WHERE tenant_id=$1 AND entity_id=$2 AND id=$3',[ref.tenantId,ref.entityId,ref.objectId])).rows[0];if(!row)throw new ApiError('CONTENT_UNAVAILABLE',503,'Document content is unavailable');return row.bytes as Buffer;},
};
type Document={id:string;jobId:string|null;inspectionId:string|null;revision:number;createdAt:string};
export type DocumentOwner=string|{inspectionId:string};
const ownerInfo=(owner:DocumentOwner)=>typeof owner==='string'?{column:'job_id',id:owner}:{column:'inspection_id',id:owner.inspectionId};
export type Version={id:string;documentId:string;number:number;filename:string;mediaType:string;byteLength:number;sha256:string;scanState:ScanState;scanEngine:string|null;createdBy:string;createdAt:string};
type Upload={jobId?:string;inspectionId?:string;documentId?:string;expectedRevision?:number;key:string;filename:string;mediaType:string;bytes:Buffer};
type Result={document:Document;version:Version};
const versionColumns='id,document_id,number,filename,media_type,byte_length,sha256,scan_state,scan_engine,created_by,created_at';
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const ids=(...values:string[])=>{if(values.some(id=>typeof id!=='string'||!uuidPattern.test(id)))throw new ApiError('INVALID_REQUEST',400,'UUID required');};
function revision(value:number|undefined){if(value===undefined||!Number.isSafeInteger(value)||value<1)throw new ApiError('INVALID_REQUEST',400,'Positive If-Match revision required');}
export async function authorizeJob(c:PoolClient,ctx:RequestContext,jobId:string,action:string,lock=false){
  ids(jobId);requireGrant(ctx,action);requireGrant(ctx,'jobs:read');
  const row=(await c.query(`SELECT j.id,j.state FROM roof_ops.job j JOIN roof_ops.branch b ON b.tenant_id=j.tenant_id AND b.entity_id=j.entity_id AND b.id=j.branch_id
    WHERE j.tenant_id=$1 AND j.entity_id=$2 AND j.id=$3 AND j.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF j':''}`,[ctx.tenantId,ctx.entityId,jobId,ctx.branchIds])).rows[0];
  if(!row)throw new ApiError('NOT_FOUND',404,'Job not found');
  if(action==='documents:upload'&&row.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs do not accept uploads');
}
async function authorizeOwner(c:PoolClient,ctx:RequestContext,owner:DocumentOwner,action:string,lock=false,allowClosedReplay=false){
  if(typeof owner==='string')return authorizeJob(c,ctx,owner,action,lock);
  ids(owner.inspectionId);requireGrant(ctx,action);requireGrant(ctx,'inspections:read');
  const mutation=action!=='documents:read';if(mutation)requireGrant(ctx,'inspections:update');
  const row=(await c.query(`SELECT i.id,i.state FROM roof_ops.inspection i JOIN roof_ops.branch b ON b.tenant_id=i.tenant_id AND b.entity_id=i.entity_id AND b.id=i.branch_id WHERE i.tenant_id=$1 AND i.entity_id=$2 AND i.id=$3 AND i.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF i':''}`,[ctx.tenantId,ctx.entityId,owner.inspectionId,ctx.branchIds])).rows[0];
  if(!row)throw new ApiError('NOT_FOUND',404,'Inspection not found');
  if(mutation&&!allowClosedReplay&&['completed','cancelled'].includes(row.state))throw new ApiError('INSPECTION_CLOSED',409,'Reopen the inspection before changing evidence');
}
async function document(c:PoolClient,ctx:RequestContext,jobId:DocumentOwner,id:string,lock=false):Promise<Document>{
  ids(id);
  const owner=ownerInfo(jobId);
  const row=(await c.query(`SELECT id,job_id,inspection_id,revision,created_at FROM roof_ops.document WHERE tenant_id=$1 AND entity_id=$2 AND ${owner.column}=$3 AND id=$4 AND retired_at IS NULL${lock?' FOR UPDATE':''}`,[ctx.tenantId,ctx.entityId,owner.id,id])).rows[0];
  if(!row)throw new ApiError('NOT_FOUND',404,'Document not found');return mapRow(row) as unknown as Document;
}
async function audit(c:PoolClient,ctx:RequestContext,docId:string,versionId:string|null,action:'upload'|'download'|'retire'|'rescan'){
  await c.query('INSERT INTO roof_ops.document_audit(tenant_id,entity_id,id,document_id,version_id,action,actor,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[ctx.tenantId,ctx.entityId,randomUUID(),docId,versionId,action,ctx.subject,ctx.requestId]);
}
function validateUpload(input:Upload){
  if(!input||Object.keys(input).some(k=>!['jobId','inspectionId','documentId','expectedRevision','key','filename','mediaType','bytes'].includes(k))||!!input.jobId===!!input.inspectionId)throw new ApiError('INVALID_REQUEST',400,'Exactly one job or inspection owner required');
  ids((input.jobId??input.inspectionId)!,...(input.documentId?[input.documentId]:[]));
  if(typeof input.key!=='string'||input.key.length<1||input.key.length>200||input.key.trim()!==input.key||/[\x00-\x1f\x7f]/.test(input.key))throw new ApiError('INVALID_REQUEST',400,'Valid Idempotency-Key required');
  if(typeof input.filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,159}$/.test(input.filename)||input.filename.includes('..')||input.filename.trim()!==input.filename)throw new ApiError('INVALID_REQUEST',400,'Safe attachment filename required');
  if(!Buffer.isBuffer(input.bytes))throw new ApiError('UNSUPPORTED_MEDIA_TYPE',415,'Binary upload required');
  if(input.bytes.length<1||input.bytes.length>MAX_DOCUMENT_BYTES)throw new ApiError('PAYLOAD_TOO_LARGE',413,'File must contain 1 byte to 5 MiB');
  const b=input.bytes;
  if(input.mediaType==='text/csv'&&b.length>MAX_CSV_DOCUMENT_BYTES)throw new ApiError('PAYLOAD_TOO_LARGE',413,'Private CSV must contain 1 byte to 1 MiB');
  let csvText:string|null=null;
  if(input.mediaType==='text/csv')try{csvText=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b);}catch{/* Invalid UTF-8 fails the media check below. */}
  const signatures:Record<string,boolean>={
    'image/png':b.length>=24&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.subarray(12,16).toString('ascii')==='IHDR'&&/\.png$/i.test(input.filename),
    'image/jpeg':b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255&&b.at(-2)===255&&b.at(-1)===217&&/\.jpe?g$/i.test(input.filename),
    'application/pdf':/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(b.subarray(0,16).toString('ascii'))&&/%%EOF\s*$/.test(b.subarray(-1024).toString('ascii'))&&/\.pdf$/i.test(input.filename),
    // Content-specific schema validation belongs to the importing workflow. The ordinary scanner still controls access.
    'text/csv':csvText!==null&&!/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(csvText)&&/\.csv$/i.test(input.filename),
  };
  if(!Object.hasOwn(signatures,input.mediaType)||!signatures[input.mediaType])throw new ApiError('INVALID_FILE',422,'File type, signature and extension must match');
  if(input.documentId)revision(input.expectedRevision);else if(input.expectedRevision!==undefined)throw new ApiError('INVALID_REQUEST',400,'Revision applies to a new version only');
}
async function scan(bytes:Buffer,mediaType:string,scanner?:DocumentScanner):Promise<{state:ScanState;engine:string|null}>{
  if(!scanner||!/^[A-Za-z0-9._-]{1,80}$/.test(scanner.name))return {state:'quarantined',engine:null};
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const state=await Promise.race([scanner.scan(Buffer.from(bytes),mediaType),new Promise<ScanState>(resolve=>{timer=setTimeout(()=>resolve('quarantined'),5000);timer.unref();})]);
    return {state:['clean','rejected'].includes(state)?state:'quarantined',engine:scanner.name};
  }catch{return {state:'quarantined',engine:scanner.name};}finally{if(timer)clearTimeout(timer);}
}
const scannerChecks=new WeakMap<DocumentScanner,{until:number;check:Promise<ScannerStatus>}>();
export type ScannerFreshness='cached'|'fresh';
export async function scannerAvailability(options:DocumentOptions,freshness:ScannerFreshness='cached'):Promise<ScannerStatus>{
 const scanner=options.scanner;if(!scanner)return 'unconfigured';
 const prior=scannerChecks.get(scanner);if(freshness==='cached'&&prior&&prior.until>Date.now())return prior.check;
 const check=scan(Buffer.from('RoofUs scanner availability control'),'text/plain',scanner).then(r=>r.state==='clean'?'available' as const:'unavailable' as const);
 scannerChecks.set(scanner,{until:Date.now()+30000,check});return check;
}
export async function scannerQualification(options:DocumentOptions,freshness:ScannerFreshness='cached'):Promise<ScannerQualification>{
 const status=await scannerAvailability(options,freshness),candidate=options.scanner?.qualificationIdentity;
 const identity=status==='available'&&typeof candidate==='string'&&/^[a-f0-9]{64}$/.test(candidate)?candidate:null;
 return {status,identity};
}
export async function uploadDocument(pool:Pool,ctx:RequestContext,input:Upload,options:DocumentOptions={}):Promise<{result:Result;replayed:boolean}>{
  requireGrant(ctx,'documents:upload');validateUpload(input);
  input={...input,bytes:Buffer.from(input.bytes)};
  // Capture the exact bytes before any asynchronous scanner or database boundary.
  const bytes=Buffer.from(input.bytes),sha256=digest(bytes),store=options.store??postgresContentStore;
  const owner:DocumentOwner=input.inspectionId?{inspectionId:input.inspectionId}:input.jobId!,ownerDetails=ownerInfo(owner);
  // Preserve the exact existing job upload hash contract so pre-migration receipts still replay.
  const requestHash=digest(Buffer.from(JSON.stringify({...(input.inspectionId?{inspectionId:input.inspectionId.toLowerCase()}:{jobId:input.jobId!.toLowerCase()}),documentId:input.documentId?.toLowerCase()??null,expectedRevision:input.expectedRevision??null,filename:input.filename,mediaType:input.mediaType,sha256})));
  return withScope(pool,ctx,async c=>{
    const identity=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),ctx.subject,input.key];
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['document',...identity])]);
    // Lock and validate current access before replay. Closure blocks new evidence, not confirmation.
    await authorizeOwner(c,ctx,owner,'documents:upload',true,true);
    const receipt=(await c.query('SELECT request_hash,document_id,response FROM roof_ops.document_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND key=$4',identity)).rows[0];
    if(receipt){
      if(receipt.request_hash!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Idempotency key was used for different input');
      await document(c,ctx,owner,receipt.document_id);return {result:receipt.response as Result,replayed:true};
    }
    if(typeof owner!=='string')await authorizeOwner(c,ctx,owner,'documents:upload');
    const id=input.documentId??randomUUID();let doc:Document;
    if(input.documentId){
      doc=await document(c,ctx,owner,id,true);
      if(doc.revision!==input.expectedRevision)throw new ApiError('REVISION_CONFLICT',409,'Document changed; refresh and review');
      doc=mapRow((await c.query('UPDATE roof_ops.document SET revision=revision+1 WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 RETURNING id,job_id,inspection_id,revision,created_at',[ctx.tenantId,ctx.entityId,id])).rows[0]) as unknown as Document;
    }else doc=mapRow((await c.query(`INSERT INTO roof_ops.document(tenant_id,entity_id,id,${ownerDetails.column},revision) VALUES($1,$2,$3,$4,1) RETURNING id,job_id,inspection_id,revision,created_at`,[ctx.tenantId,ctx.entityId,id,ownerDetails.id])).rows[0]) as unknown as Document;
    const verdict=await scan(bytes,input.mediaType,options.scanner),versionId=randomUUID(),objectId=randomUUID();
    await store.put(c,privateDocumentObjectRef(ctx,objectId),bytes);
    const version=mapRow((await c.query(`INSERT INTO roof_ops.document_version(tenant_id,entity_id,id,document_id,number,object_id,filename,media_type,byte_length,sha256,scan_state,scan_engine,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${versionColumns}`,[ctx.tenantId,ctx.entityId,versionId,id,doc.revision,objectId,input.filename,input.mediaType,bytes.length,sha256,verdict.state,verdict.engine,ctx.subject])).rows[0]) as unknown as Version;
    await audit(c,ctx,id,versionId,'upload');const result={document:doc,version};
    await c.query('INSERT INTO roof_ops.document_receipt(tenant_id,entity_id,subject,key,request_hash,document_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,requestHash,id,JSON.stringify(result)]);
    return {result,replayed:false};
  });
}

// A rescan always creates a fresh immutable version. The original verdict,
// bytes and any historical evidence referring to it remain unchanged.
export async function rescanDocument(pool:Pool,ctx:RequestContext,owner:DocumentOwner,docId:string,sourceVersionId:string,expectedRevision:number,key:string,options:DocumentOptions={}){
  requireGrant(ctx,'documents:read');requireGrant(ctx,'documents:upload');
  const ownerDetails=ownerInfo(owner);ids(ownerDetails.id,docId,sourceVersionId);revision(expectedRevision);
  if(typeof key!=='string'||key.length<1||key.length>200||key.trim()!==key||/[\x00-\x1f\x7f]/.test(key))throw new ApiError('INVALID_REQUEST',400,'Valid Idempotency-Key required');
  const ownerValue=ownerDetails.id.toLowerCase(),documentId=docId.toLowerCase(),sourceId=sourceVersionId.toLowerCase();
  const requestHash=digest(Buffer.from(JSON.stringify({action:'rescan',ownerType:ownerDetails.column,ownerId:ownerValue,documentId,sourceVersionId:sourceId,expectedRevision})));
  return withScope(pool,ctx,async c=>{
    if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
    const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
    if(!member)throw new ApiError('FORBIDDEN',403,'Current membership required');
    const now={...ctx,branchIds:ctx.branchIds.filter(b=>member.branch_ids.includes(b)),grants:ctx.grants.filter(g=>member.grants.includes(g))};
    requireGrant(now,'documents:read');requireGrant(now,'documents:upload');
    const identity=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),ctx.subject,key];
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['document',...identity])]);
    const ownerTable=typeof owner==='string'?'job':'inspection';
    const branch=(await c.query(`SELECT branch_id FROM roof_ops.${ownerTable} WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND branch_id=ANY($4::uuid[])`,[ctx.tenantId,ctx.entityId,ownerDetails.id,now.branchIds])).rows[0];
    if(!branch||(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch.branch_id])).rowCount!==1)throw new ApiError('NOT_FOUND',404,'Document owner not found');
    // A replay confirms the original write and remains available after the
    // owner closes, while new rescans below recheck current write eligibility.
    if(typeof owner!=='string')requireGrant(now,'inspections:update');
    await authorizeOwner(c,now,owner,'documents:read',true);
    const lockedOwner=(await c.query(`SELECT branch_id FROM roof_ops.${ownerTable} WHERE tenant_id=$1 AND entity_id=$2 AND id=$3`,[ctx.tenantId,ctx.entityId,ownerDetails.id])).rows[0];
    if(!lockedOwner||lockedOwner.branch_id!==branch.branch_id)throw new ApiError('REVISION_CONFLICT',409,'Document owner changed; refresh and retry');
    const receipt=(await c.query('SELECT request_hash,document_id,response FROM roof_ops.document_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND key=$4',identity)).rows[0];
    if(receipt){
      if(receipt.request_hash!==requestHash||receipt.document_id!==documentId)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Idempotency key was used for different input');
      await document(c,now,owner,documentId);
      const result=receipt.response;
      const proof=(await c.query('SELECT * FROM roof_ops.document_rescan WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND key=$4',identity)).rows[0];
      const version=(await c.query(`SELECT ${versionColumns} FROM roof_ops.document_version WHERE tenant_id=$1 AND entity_id=$2 AND id=$3`,[ctx.tenantId,ctx.entityId,result?.version?.id])).rows[0];
      const source=(await c.query(`SELECT ${versionColumns} FROM roof_ops.document_version WHERE tenant_id=$1 AND entity_id=$2 AND document_id=$3 AND id=$4`,[ctx.tenantId,ctx.entityId,documentId,sourceId])).rows[0];
      const events=(await c.query("SELECT * FROM roof_ops.document_audit WHERE tenant_id=$1 AND entity_id=$2 AND document_id=$3 AND version_id=$4 AND action='rescan'",[ctx.tenantId,ctx.entityId,documentId,result?.version?.id])).rows;
      if(!proof||proof.document_id!==documentId||proof.source_version_id!==sourceId||proof.result_version_id!==result?.version?.id||result?.sourceVersionId!==sourceId||!source||source.number!==expectedRevision||source.scan_state!=='quarantined'||!version||version.document_id!==documentId||version.number!==source.number+1||!['clean','rejected'].includes(version.scan_state)||!version.scan_engine||version.created_by!==ctx.subject||version.sha256!==source.sha256||version.byte_length!==source.byte_length||version.filename!==source.filename||version.media_type!==source.media_type||result?.document?.id!==documentId||result?.document?.revision!==version.number||result?.document?.[typeof owner==='string'?'jobId':'inspectionId']!==ownerValue||stableJSON(mapRow(version))!==stableJSON(result.version)||events.length!==1||events[0].actor!==ctx.subject||events[0].request_id!==proof.request_id)throw new ApiError('CONTENT_INTEGRITY',503,'Rescan receipt integrity failed');
      return {result,replayed:true};
    }
    await authorizeOwner(c,now,owner,'documents:upload');
    const doc=await document(c,now,owner,documentId,true);
    if(doc.revision!==expectedRevision)throw new ApiError('REVISION_CONFLICT',409,'Document changed; refresh and review');
    const source=(await c.query(`SELECT ${versionColumns},object_id FROM roof_ops.document_version WHERE tenant_id=$1 AND entity_id=$2 AND document_id=$3 AND id=$4`,[ctx.tenantId,ctx.entityId,documentId,sourceId])).rows[0];
    if(!source)throw new ApiError('NOT_FOUND',404,'Document version not found');
    if(source.number!==doc.revision||source.scan_state!=='quarantined')throw new ApiError('DOCUMENT_RESCAN_INELIGIBLE',409,'Only the current quarantined version may be rescanned');
    if(!options.scanner||!/^[A-Za-z0-9._-]{1,80}$/.test(options.scanner.name))throw new ApiError('DOCUMENT_SCANNER_UNAVAILABLE',503,'Document scanner is not available');
    const store=options.store??postgresContentStore,bytes=await store.get(c,privateDocumentObjectRef(ctx,source.object_id));
    if(!Buffer.isBuffer(bytes)||bytes.length!==source.byte_length||digest(bytes)!==source.sha256)throw new ApiError('CONTENT_INTEGRITY',503,'Document content integrity check failed');
    const verdict=await scan(bytes,source.media_type,options.scanner);
    if(verdict.state==='quarantined')throw new ApiError('DOCUMENT_SCANNER_UNAVAILABLE',503,'Document scanner is not available');
    const versionId=randomUUID(),objectId=randomUUID();await store.put(c,privateDocumentObjectRef(ctx,objectId),bytes);
    const updated=mapRow((await c.query('UPDATE roof_ops.document SET revision=revision+1 WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND revision=$4 RETURNING id,job_id,inspection_id,revision,created_at',[ctx.tenantId,ctx.entityId,documentId,expectedRevision])).rows[0]) as unknown as Document;
    const version=mapRow((await c.query(`INSERT INTO roof_ops.document_version(tenant_id,entity_id,id,document_id,number,object_id,filename,media_type,byte_length,sha256,scan_state,scan_engine,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${versionColumns}`,[ctx.tenantId,ctx.entityId,versionId,documentId,updated.revision,objectId,source.filename,source.media_type,source.byte_length,source.sha256,verdict.state,verdict.engine,ctx.subject])).rows[0]) as unknown as Version;
    await c.query('INSERT INTO roof_ops.document_rescan(tenant_id,entity_id,result_version_id,document_id,source_version_id,subject,key,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[ctx.tenantId,ctx.entityId,versionId,documentId,sourceId,ctx.subject,key,ctx.requestId]);
    await audit(c,ctx,documentId,versionId,'rescan');
    const result={document:updated,version,sourceVersionId:sourceId};
    await c.query('INSERT INTO roof_ops.document_receipt(tenant_id,entity_id,subject,key,request_hash,document_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,requestHash,documentId,JSON.stringify(result)]);
    return {result,replayed:false};
  });
}
function page(query:{limit?:number;afterId?:string}){
  const limit=query.limit??25;if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new ApiError('INVALID_REQUEST',400,'limit must be 1 to 100');
  if(query.afterId)ids(query.afterId);return {limit,afterId:query.afterId??null};
}
export async function listDocuments(pool:Pool,ctx:RequestContext,jobId:DocumentOwner,query:{limit?:number;afterId?:string}={}){
  return withScope(pool,ctx,async c=>{await authorizeOwner(c,ctx,jobId,'documents:read');const p=page(query);
    const owner=ownerInfo(jobId);
    const rows=(await c.query(`SELECT id,job_id,inspection_id,revision,created_at FROM roof_ops.document WHERE tenant_id=$1 AND entity_id=$2 AND ${owner.column}=$3 AND retired_at IS NULL AND ($4::uuid IS NULL OR id>$4) ORDER BY id LIMIT $5`,[ctx.tenantId,ctx.entityId,owner.id,p.afterId,p.limit+1])).rows;
    const records=rows.slice(0,p.limit).map(r=>mapRow(r) as unknown as Document);return {records,nextCursor:rows.length>p.limit?records.at(-1)!.id:null};
  });
}
export async function listVersions(pool:Pool,ctx:RequestContext,jobId:DocumentOwner,documentId:string,query:{limit?:number;afterId?:string}={}){
  return withScope(pool,ctx,async c=>{await authorizeOwner(c,ctx,jobId,'documents:read');await document(c,ctx,jobId,documentId);const p=page(query);
    const rows=(await c.query(`SELECT ${versionColumns} FROM roof_ops.document_version WHERE tenant_id=$1 AND entity_id=$2 AND document_id=$3 AND ($4::uuid IS NULL OR id>$4) ORDER BY id LIMIT $5`,[ctx.tenantId,ctx.entityId,documentId,p.afterId,p.limit+1])).rows;
    const records=rows.slice(0,p.limit).map(r=>mapRow(r) as unknown as Version);return {records,nextCursor:rows.length>p.limit?records.at(-1)!.id:null};
  });
}
export async function downloadDocument(pool:Pool,ctx:RequestContext,jobId:DocumentOwner,documentId:string,versionId:string,options:DocumentOptions={}){
  ids(versionId);return withScope(pool,ctx,async c=>{
    await authorizeOwner(c,ctx,jobId,'documents:read');await document(c,ctx,jobId,documentId);
    const row=(await c.query(`SELECT ${versionColumns},object_id FROM roof_ops.document_version WHERE tenant_id=$1 AND entity_id=$2 AND document_id=$3 AND id=$4`,[ctx.tenantId,ctx.entityId,documentId,versionId])).rows[0];
    if(!row)throw new ApiError('NOT_FOUND',404,'Version not found');
    if(row.scan_state!=='clean')throw new ApiError('DOCUMENT_QUARANTINED',409,'Document is not approved for download');
    const bytes=await (options.store??postgresContentStore).get(c,privateDocumentObjectRef(ctx,row.object_id));
    if(bytes.length!==row.byte_length||digest(bytes)!==row.sha256)throw new ApiError('CONTENT_INTEGRITY',503,'Document integrity check failed');
    await audit(c,ctx,documentId,versionId,'download');delete row.object_id;
    return {bytes,version:mapRow(row) as unknown as Version};
  });
}
export async function retireDocument(pool:Pool,ctx:RequestContext,jobId:DocumentOwner,id:string,expectedRevision:number){
  revision(expectedRevision);return withScope(pool,ctx,async c=>{
    await authorizeOwner(c,ctx,jobId,'documents:delete',true);const doc=await document(c,ctx,jobId,id,true);
    if(doc.revision!==expectedRevision)throw new ApiError('REVISION_CONFLICT',409,'Document changed; refresh and review');
    await c.query('UPDATE roof_ops.document SET retired_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3',[ctx.tenantId,ctx.entityId,id]);await audit(c,ctx,id,null,'retire');
  });
}

