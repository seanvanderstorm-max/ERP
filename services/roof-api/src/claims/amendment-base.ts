import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';

export type V=Record<string,any>;
export const baseTable='roof_ops.job_amendment_base_event';
export const bad=(m:string):never=>{throw new ApiError('INVALID_REQUEST',400,m);};
export const conflict=(m:string):never=>{throw new ApiError('AMENDMENT_CONFLICT',409,m);};
export const corrupt=():never=>{throw new ApiError('AMENDMENT_INTEGRITY',503,'The retained customer amendment evidence could not be verified.');};
export const id=(v:unknown):string=>typeof v==='string'&&uuidPattern.test(v)?v.toLowerCase():bad('Select a valid record.');
export const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const positive=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0&&Number(n)<=2147483647;
export function wording(v:unknown,max:number,label:string){return typeof v==='string'&&v.trim()&&v.trim().length<=max&&!/\p{Cc}/u.test(v)?v.trim():bad('Enter '+label+' in 1 to '+max+' characters.');}
export function date(v:unknown){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'0001-01-01'||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||
    new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)return bad('Enter a valid signed date.');
  return v;
}
export function headPin(p:V){
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||p.expectedRevision>=2147483647||
    (p.expectedRevision===0?p.expectedSha256!==null:!sha(p.expectedSha256)))return bad('Use the current revision and checksum.');
  return {expectedRevision:p.expectedRevision,expectedSha256:p.expectedSha256};
}
export function evidence(p:V){
  if(p?.kind==='external_reference'){
    exact(p,['kind','reference','sha256']);if(!sha(p.sha256))return bad('Enter the SHA-256 checksum for the externally retained signed document.');
    return {kind:p.kind,reference:wording(p.reference,200,'the external signed document reference'),sha256:p.sha256};
  }
  exact(p,['kind','documentId','versionId','sha256']);
  if(p.kind!=='job_document'||!sha(p.sha256))return bad('Choose a retained private job document version and its checksum.');
  return {kind:p.kind,documentId:id(p.documentId),versionId:id(p.versionId),sha256:p.sha256};
}
export async function verifyPrivateEvidence(c:PoolClient,jobId:string,e:V,fresh:boolean){
  if(e.kind!=='job_document')return;
  const row=(await c.query(`SELECT v.sha256,v.scan_state,d.retired_at,v.byte_length,octet_length(o.bytes) AS actual_size,encode(sha256(o.bytes),'hex') AS actual_sha
    FROM roof_ops.document d JOIN roof_ops.document_version v ON (v.tenant_id,v.entity_id,v.document_id)=(d.tenant_id,d.entity_id,d.id)
    JOIN roof_ops.document_content o ON (o.tenant_id,o.entity_id,o.id)=(v.tenant_id,v.entity_id,v.object_id)
    WHERE d.job_id=$1 AND d.id=$2 AND v.id=$3`,[jobId,e.documentId,e.versionId])).rows[0];
  if(!row||row.sha256!==e.sha256||row.scan_state!=='clean'||fresh&&row.retired_at)
    return fresh?conflict('Choose a clean, retained signed document version from this job.'):corrupt();
  if(row.actual_sha!==row.sha256||row.byte_length!==row.actual_size)return corrupt();
}
function facts(p:V){
  if(typeof p.originalAmountCents!=='string'||!/^(0|[1-9]\d{0,14})$/.test(p.originalAmountCents))return bad('Enter the original contract amount in nonnegative whole cents.');
  return {customerId:id(p.customerId),contractReference:wording(p.contractReference,200,'the signed contract reference'),
    convertedJobReference:wording(p.convertedJobReference,200,'the external or converted job reference'),signer:wording(p.signer,200,'the named signer'),
    signedDate:date(p.signedDate),originalAmountCents:p.originalAmountCents,evidence:evidence(p.evidence)};
}
function parse(p:V):V{
  const keys=['action','expectedRevision','expectedSha256'];
  if(p?.action==='record'){
    exact(p,[...keys,'customerId','contractReference','convertedJobReference','signer','signedDate','originalAmountCents','evidence']);
    return {action:'record',...headPin(p),...facts(p)};
  }
  exact(p,[...keys,'reviewNote']);if(!['verify','return'].includes(p.action))return bad('Select a base contract action.');
  return {action:p.action,...headPin(p),reviewNote:wording(p.reviewNote,500,'the independent review note')};
}
function fullFacts(e:V){return {...facts(e),customerName:e.customerName,recordedBy:e.recordedBy,provenance:e.provenance};}
const select=`SELECT b.*,p.event AS prior,p.event_sha256 AS prior_sha FROM ${baseTable} b LEFT JOIN ${baseTable} p
  ON (p.tenant_id,p.entity_id,p.job_id,p.revision)=(b.tenant_id,b.entity_id,b.job_id,b.previous_revision)`;
async function checked(c:PoolClient,row:V):Promise<V>{
  const e=row.event,p=row.prior;
  if(!e||proposalHash(e)!==row.event_sha256||e.id!==row.id||e.jobId!==row.job_id||e.branchId!==row.branch_id||e.customerId!==row.customer_id||
    e.actor!==row.actor||e.status!==row.status||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||e.previousSha256!==row.prior_sha||
    p&&proposalHash(p)!==e.previousSha256||e.provenance!=='observed_external_signature'||(e.evidence?.versionId??null)!==row.document_version_id)return corrupt();
  try{
    const pins={expectedRevision:e.revision-1,expectedSha256:e.previousSha256};
    let cmd:V;
    if(e.status==='recorded'){
      if(e.recordedBy!==e.actor||e.reviewNote!==null||e.signedDate>e.createdAt.slice(0,10))return corrupt();
      cmd=parse({action:'record',...pins,...facts(e)});
    }else{
      if(!['verified','returned'].includes(e.status)||p?.status!=='recorded'||e.actor===p.recordedBy||proposalHash(fullFacts(p))!==proposalHash(fullFacts(e)))return corrupt();
      cmd=parse({action:e.status==='verified'?'verify':'return',...pins,reviewNote:e.reviewNote});
    }
    if(proposalHash({jobId:e.jobId,...cmd})!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  await verifyPrivateEvidence(c,e.jobId,e.evidence,false);
  return {...e,sha256:row.event_sha256};
}
export async function baseAt(c:PoolClient,jobId:string,revision?:number){
  const row=(await c.query(select+' WHERE b.job_id=$1 AND ($2::int IS NULL OR b.revision=$2) ORDER BY b.revision DESC LIMIT 1',[jobId,revision??null])).rows[0];
  return row?checked(c,row):null;
}
export async function baseHistory(c:PoolClient,jobId:string,before?:number){
  const rows=(await c.query(select+' WHERE b.job_id=$1 AND ($2::int IS NULL OR b.revision<$2) ORDER BY b.revision DESC LIMIT 26',[jobId,before??null])).rows;
  const items:V[]=[];for(const r of rows.slice(0,25))items.push(await checked(c,r));
  return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
}
export async function baseManifest(c:PoolClient,jobs:string[]){
  const out=[],rows=(await c.query(select+' WHERE b.job_id=ANY($1::uuid[]) ORDER BY b.job_id,b.revision',[jobs])).rows;
  for(const row of rows)out.push({event:await checked(c,row),requestKey:row.request_key,requestSha256:row.request_sha256});return out;
}
export async function nativeConversionContext(c:PoolClient,job:V){
  const native=(await c.query('SELECT id,contract_id,snapshot,snapshot_sha256 FROM roof_ops.contract_conversion WHERE job_id=$1 AND branch_id=$2',[job.id,job.branchId])).rows[0];
  if(native&&(proposalHash(native.snapshot)!==native.snapshot_sha256||native.snapshot.mode!=='synthetic'||native.snapshot.legalAccepted!==false||
    native.snapshot.contractId!==native.contract_id||native.snapshot.job?.id!==job.id))return corrupt();
  return native?{contractId:native.contract_id,conversionId:native.id,provenance:'synthetic_conversion',legalAccepted:false}:null;
}
export async function recordBase(c:PoolClient,now:RequestContext,job:V,customerName:string,input:V,key:string){
  const cmd=parse(input),digest=proposalHash({jobId:job.id,...cmd});
  requireGrant(now,cmd.action==='record'?'contracts:create':'contracts:accept',job.branchId);
  const duplicate=(await c.query(select+' WHERE b.actor=$1 AND b.request_key=$2',[now.subject,key])).rows[0];
  if(duplicate){
    if(duplicate.job_id!==job.id||duplicate.request_sha256!==digest)return conflict('This key belongs to another base contract action.');
    return {event:await checked(c,duplicate),replayed:true};
  }
  if(job.state==='archived')return conflict('Archived jobs cannot accept changes to the signed base.');
  const prior=await baseAt(c,job.id);
  if((prior?.revision??0)!==cmd.expectedRevision||(prior?.sha256??null)!==cmd.expectedSha256)return conflict('The signed base changed. Refresh before saving.');
  const createdAt=new Date().toISOString();let details:V;
  if(cmd.action==='record'){
    if(cmd.customerId!==job.customerId||cmd.signedDate>createdAt.slice(0,10))return bad('Use the job customer and a signed date through today.');
    details={...facts(cmd),customerName,provenance:'observed_external_signature',recordedBy:now.subject,status:'recorded',reviewNote:null};
  }else{
    if(!prior||prior.status!=='recorded')return conflict('Select a base contract observation awaiting independent review.');
    if(prior.actor===now.subject)throw new ApiError('SEPARATION_OF_DUTIES',403,'Another staff member must review the signed base.');
    details={...fullFacts(prior),status:cmd.action==='verify'?'verified':'returned',reviewNote:cmd.reviewNote};
  }
  if(details.evidence.kind==='job_document'){
    requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,details.evidence,cmd.action!=='return');
  }
  const e:V={id:randomUUID(),jobId:job.id,branchId:job.branchId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt,...details};
  const hash=proposalHash(e);
  await c.query(`INSERT INTO ${baseTable}(tenant_id,entity_id,job_id,branch_id,customer_id,id,revision,previous_revision,previous_sha256,status,actor,document_version_id,
    event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [now.tenantId,now.entityId,job.id,job.branchId,e.customerId,e.id,e.revision,prior?.revision??null,e.previousSha256,e.status,now.subject,e.evidence.versionId??null,e,hash,key,digest]);
  return {event:{...e,sha256:hash},replayed:false};
}
