import type {Pool,PoolClient} from 'pg';
import {randomUUID} from 'node:crypto';
import {heldCheckManifest} from './held-checks.js';
import {heldReturnPreservation} from './held-check-returns.js';
import {mortgagePreservation} from './mortgage-case.js';
import {depreciationPreservation} from './depreciation-file.js';
import {externalPreservation} from './collection-external-applications.js';
import {disputePreservation} from './collection-dispute-routes.js';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {claimMember,claimJob,claimRetained} from '../claims/service.js';
import {collectionObservationData} from './data.js';

type V=Record<string,any>;
const bad=():never=>{throw new ApiError('COLLECTION_OBSERVATION_INTEGRITY',503,'Collection observation history is inconsistent');};
const same=(a:unknown,b:unknown)=>stableJSON(a)===stableJSON(b);

/** Build lookups without altering the ordered rows returned in the manifest. */
export function indexCollectionVersions(versions:readonly V[]){
 const byRecord=new Map<string,V[]>(),byId=new Map<string,V>();
 for(const version of versions){
  // A duplicate identifier must never be silently replaced in the index.
  if(byId.has(version.id))bad();
  byId.set(version.id,version);
  const history=byRecord.get(version.record_id);
  if(history)history.push(version);else byRecord.set(version.record_id,[version]);
 }
 return {byRecord,byId};
}

/**
 * Export only the caller's currently assigned branches from the same scoped,
 * repeatable-read snapshot as the recovery dump. Domain validation is read-only;
 * a temporary savepoint verifies the caller supplied an explicit transaction.
 * The ordinary collection service's FOR SHARE locks are not permitted here.
 */
async function requireSnapshot(c:PoolClient){
 // A READ COMMITTED caller could observe the root, history and receipts at
 // different revisions. Do not return a supposedly coherent manifest unless
 // the caller actually supplied a stable transaction snapshot.
 const isolation=(await c.query('SHOW transaction_isolation')).rows[0]?.transaction_isolation;
 if(isolation!=='repeatable read'&&isolation!=='serializable')
  throw new ApiError('COLLECTION_SNAPSHOT_REQUIRED',503,'Collection recovery requires a consistent database snapshot');
 // An autocommit connection can advertise repeatable read as its default while
 // each statement still gets a different transaction/snapshot. PostgreSQL
 // permits SAVEPOINT only inside an explicit transaction block. Release the
 // guard immediately; no domain data is written by this check.
 const guard=`roof_collection_${randomUUID().replaceAll('-','')}`;
 try{await c.query(`SAVEPOINT ${guard}`);}
 catch(error){
  if((error as {code?:string})?.code==='25P01')throw new ApiError('COLLECTION_SNAPSHOT_REQUIRED',503,'Collection recovery requires an explicit database transaction');
  throw error;
 }
 await c.query(`RELEASE SAVEPOINT ${guard}`);
}

export async function scopedCollectionObservationsManifest(c:PoolClient,ctx:RequestContext){
 const now=await claimMember(c,ctx,'claim-collections:read',false),branches=now.branchIds;
 await requireSnapshot(c);
 // A recovery manifest represents the entire explicitly requested scope. If a
 // branch was revoked, returning the intersection would silently omit data.
 const requested=ctx.branchIds.map(x=>x.toLowerCase()),current=branches.map(x=>x.toLowerCase());
 if(new Set(requested).size!==requested.length||new Set(current).size!==current.length||
    JSON.stringify([...requested].sort())!==JSON.stringify([...current].sort()))
   throw new ApiError('FORBIDDEN',403,'Current recovery branch scope required');
 const heldCheckEvents=await heldCheckManifest(c,now);
 const returnEvents=heldCheckEvents.length?await heldReturnPreservation(c,now):[];
 const mortgageCaseEvents=heldCheckEvents.length?await mortgagePreservation(c,now):[];
 const depreciationFileEvents=await depreciationPreservation(c,branches);
 const collectionApplicationEvents=now.grants.includes('cash:read')&&now.grants.includes('billing:read')?await externalPreservation(c,branches):[];
 const held={...(heldCheckEvents.length?{heldCheckEvents}:{}),...(returnEvents.length?{heldCheckReturnEvents:returnEvents}:{}),...(mortgageCaseEvents.length?{mortgageCaseEvents}:{}),...(depreciationFileEvents.length?{depreciationFileEvents}:{}),
   ...(collectionApplicationEvents.length?{collectionApplicationEvents}:{}),...(now.grants.includes('billing:read')?await disputePreservation(c,branches):{})};
 if(!(await c.query('SELECT 1 FROM roof_ops.claim_collection_observation WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[branches])).rowCount){
   const empty={records:[] as V[],versions:[] as V[],commands:[] as V[],...held};return {...empty,sha256:proposalHash(empty)};
 }
 const records=(await c.query('SELECT * FROM roof_ops.claim_collection_observation WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[branches])).rows;
 const versions=(await c.query('SELECT v.* FROM roof_ops.claim_collection_observation_version v JOIN roof_ops.claim_collection_observation r ON r.tenant_id=v.tenant_id AND r.entity_id=v.entity_id AND r.id=v.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY v.record_id,v.number',[branches])).rows;
 const commands=(await c.query('SELECT d.* FROM roof_ops.claim_collection_observation_command d JOIN roof_ops.claim_collection_observation r ON r.tenant_id=d.tenant_id AND r.entity_id=d.entity_id AND r.id=d.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY d.subject,d.key',[branches])).rows;
 const {byRecord:versionsByRecord,byId:versionsById}=indexCollectionVersions(versions);
 for(const raw of records){
  const r=mapRow(raw) as V;
  await verifyRecordSource(c,ctx,now,r);
  const history=versionsByRecord.get(r.id)??[];
  if(history.length!==r.revision||!same(history.at(-1)?.snapshot,r))bad();
  for(const [i,v] of history.entries())verifyVersion(r,v,i+1);
 }
 const seen=new Set<string>();
 for(const cmd of commands){
  const v=versionsById.get(cmd.response?.versionId)??bad();
  if(seen.has(v.id))bad();
  verifyReceipt(cmd,v);seen.add(v.id);
 }
 if(seen.size!==versions.length)bad();
 const manifest={records,versions,commands,...held};return {...manifest,sha256:proposalHash(manifest)};
}

async function verifyRecordSource(c:PoolClient,ctx:RequestContext,now:RequestContext,r:V){
  const source=r.source;
  const claimRaw=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1',[r.claimId])).rows[0];if(!claimRaw)bad();
  const claim=mapRow(claimRaw) as V,job=await claimJob(c,now,r.jobId,'claims:read',false,true);await claimRetained(c,claim);
  if(r.tenantId!==ctx.tenantId||r.entityId!==ctx.entityId||r.claimId!==claim.id||r.jobId!==claim.jobId||r.branchId!==claim.branchId||r.jobId!==job.id||r.branchId!==job.branchId||['branchId','customerId','propertyId'].some(k=>claim.source?.[k]!==job[k])||!Number.isSafeInteger(claim.source?.revision)||claim.source.revision<1||claim.source.revision>job.revision)bad();
  if(!source||!same(Object.keys(source).sort(),['branchId','claimRevision','claimSnapshot','claimVersionId','jobId'])||source.jobId!==r.jobId||source.branchId!==r.branchId||typeof source.claimVersionId!=='string'||!uuidPattern.test(source.claimVersionId)||!Number.isSafeInteger(source.claimRevision)||source.claimRevision<1||source.claimRevision>claim.revision)bad();
  const claimVersion=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE id=$1 AND record_id=$2 AND number=$3',[source.claimVersionId,r.claimId,source.claimRevision])).rows[0];
  if(!claimVersion||!claimVersion.snapshot?.source||!same(claimVersion.snapshot,source.claimSnapshot)||proposalHash(claimVersion.snapshot)!==claimVersion.snapshot_sha256||claimVersion.snapshot?.id!==claim.id||claimVersion.snapshot?.revision!==source.claimRevision||claimVersion.snapshot?.jobId!==r.jobId||claimVersion.snapshot?.branchId!==r.branchId)bad();
  const claimReceipts=(await c.query("SELECT * FROM roof_ops.insurance_claim_command WHERE record_id=$1 AND response->>'versionId'=$2 LIMIT 2",[claim.id,claimVersion.id])).rows;
  const cp=claimVersion.action==='create'?{jobId:claimVersion.snapshot.jobId,jobRevision:claimVersion.snapshot.source.revision,data:claimVersion.snapshot.data}:{data:claimVersion.snapshot.data};
  const ch=proposalHash({action:claimVersion.action,recordId:claimVersion.action==='create'?null:claim.id,expected:claimVersion.action==='create'?null:claimVersion.number-1,p:cp});
  if(claimVersion.action!==(claimVersion.number===1?'create':'update')||claimReceipts.length!==1||claimReceipts[0].subject!==claimVersion.actor||claimReceipts[0].request_hash!==ch||!same(claimReceipts[0].response?.record,claimVersion.snapshot))bad();
}

function verifyVersion(r:V,v:V,number:number){
   const s=v.snapshot;
   if(v.number!==number||v.action!==(number===1?'create':'update')||!s||s.id!==r.id||s.revision!==v.number||s.tenantId!==r.tenantId||s.entityId!==r.entityId||s.claimId!==r.claimId||s.jobId!==r.jobId||s.branchId!==r.branchId||s.createdBy!==r.createdBy||s.createdAt!==r.createdAt||number===1&&v.actor!==r.createdBy||!same(s.source,r.source)||proposalHash(s)!==v.snapshot_sha256)bad();
   try{if(!same(collectionObservationData(s.data),s.data))bad();}catch{bad();}
}

function verifyReceipt(cmd:V,v:V){
  if(!cmd.response||typeof cmd.response!=='object'||Array.isArray(cmd.response)||Object.keys(cmd.response).sort().join(',')!=='record,versionId'||typeof cmd.response.versionId!=='string'||!uuidPattern.test(cmd.response.versionId))bad();
  if(v.id!==cmd.response.versionId||v.actor!==cmd.subject||v.record_id!==cmd.record_id||!same(v.snapshot,cmd.response?.record))bad();
  const s=v.snapshot,p=v.action==='create'?{claimId:s.claimId,claimRevision:s.source.claimRevision,data:s.data}:{data:s.data};
  const h=proposalHash({action:v.action,recordId:v.action==='create'?null:v.record_id,expected:v.action==='create'?null:v.number-1,p});
  if(cmd.request_hash!==h)bad();
}

/** Validate a single claim with bounded pages for both records and histories.
 * The caller keeps this snapshot open until all bytes have been prepared. */
export async function* verifiedClaimObservations(c:PoolClient,ctx:RequestContext,claimId:string,signal:AbortSignal){
 await requireSnapshot(c);
 const now=await claimMember(c,ctx,'claim-collections:read',false);
 let afterId:string|null=null;
 const pageSize=32;
 for(;;){
  signal.throwIfAborted();
  const records:V[]=(await c.query('SELECT * FROM roof_ops.claim_collection_observation WHERE claim_id=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3',[claimId,afterId,pageSize])).rows;
  for(const raw of records){
   signal.throwIfAborted();
   const r=mapRow(raw) as V;
   await verifyRecordSource(c,ctx,now,r);
   yield {type:'observation' as const,id:r.id,revision:r.revision,
    claimRevision:r.source.claimRevision,claimVersionId:r.source.claimVersionId,data:r.data};
   let seen=0;
   for(;;){
    signal.throwIfAborted();
    const versions=(await c.query('SELECT * FROM roof_ops.claim_collection_observation_version WHERE record_id=$1 AND number>$2 ORDER BY number LIMIT $3',[r.id,seen,pageSize])).rows;
    if(!versions.length)break;
    const receipts=(await c.query("SELECT * FROM roof_ops.claim_collection_observation_command WHERE record_id=$1 AND response->>'versionId'=ANY($2::text[]) LIMIT $3",[r.id,versions.map(v=>v.id),versions.length+1])).rows;
    const byId=new Map(receipts.map(receipt=>[receipt.response?.versionId,receipt]));
    if(receipts.length!==versions.length||byId.size!==versions.length)bad();
    for(const v of versions){
     verifyVersion(r,v,++seen);
     verifyReceipt(byId.get(v.id)??bad(),v);
     if(seen>r.revision||seen===r.revision&&!same(v.snapshot,r))bad();
     yield {type:'version' as const,recordId:r.id,number:v.number,action:v.action,data:v.snapshot.data};
    }
    if(versions.length<pageSize)break;
   }
   const count=(await c.query('SELECT count(*) n FROM roof_ops.claim_collection_observation_command WHERE record_id=$1',[r.id])).rows[0];
   if(seen!==r.revision||Number(count?.n)!==seen)bad();
  }
  if(records.length<pageSize)return;
  afterId=records.at(-1)!.id;
 }
}

export const collectionObservationsManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedCollectionObservationsManifest(c,ctx),true);
