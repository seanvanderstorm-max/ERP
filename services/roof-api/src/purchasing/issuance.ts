import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {purchasingAccess,fetchPurchase,assertCurrentPurchase} from './service.js';
import {descriptor,supplierPayload,validateReceipt,fail,type V,type IssuanceOptions,type SupplierReceipt} from './issuance-contract.js';
import {purchaseOrderNumbers} from './po-numbers.js';
export const issuanceReads=['purchasing:read','jobs:read','estimates:read','inspections:read','properties:read','customers:read'];
export const issuanceWorkerGrants=[...issuanceReads,'purchasing:issue-work'];
const scope=(ctx:RequestContext)=>[ctx.tenantId,ctx.entityId];
const uuid=(s:any):string=>typeof s==='string'&&uuidPattern.test(s)?s.toLowerCase():fail('INVALID_REQUEST',400,'UUID required');
async function tx<T>(pool:Pool,ctx:RequestContext,fn:(c:PoolClient)=>Promise<T>){for(let n=0;;n++)try{return await withScope(pool,ctx,async c=>{await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',...scope(ctx)])]);return fn(c);});}catch(e){if(n<2&&['40001','40P01'].includes((e as any).code))continue;throw safeDatabaseError(e);}}
async function member(c:PoolClient,ctx:RequestContext,grant:string){
 const m=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[uuid(ctx.subject),...scope(ctx)])).rows[0];if(!m)fail('FORBIDDEN',403,'Current assigned membership required');
 const current={...ctx,branchIds:ctx.branchIds.filter(b=>m.branch_ids.includes(b)),grants:ctx.grants.filter(g=>m.grants.includes(g))};purchasingAccess(current);requireGrant(current,grant);return current;
}
async function gate(c:PoolClient,o:IssuanceOptions){
 if(!o.syntheticAuthorization||!o.adapter||o.adapter.mode!=='synthetic')fail('ISSUANCE_DISABLED',503,'Supplier issuance is unconfigured; only explicit isolated synthetic tests are enabled');descriptor(o.adapter!);
 const r=(await c.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0],allowed:V={roof_phase2a_test:'roof_phase2a_synthetic',roof_phase2a_restore:'roof_phase2a_synthetic_restore'};
 if(!allowed[r.name]||allowed[r.name]!==r.marker)fail('ISSUANCE_DISABLED',503,'Supplier test issuance requires an isolated marked test or restore database');
}
export async function issueRow(c:PoolClient,ctx:RequestContext,id:string,lock=false):Promise<V>{
 const row=(await c.query(`SELECT i.* FROM roof_ops.purchase_issue i JOIN roof_ops.branch b ON b.tenant_id=i.tenant_id AND b.entity_id=i.entity_id AND b.id=i.branch_id WHERE i.id=$1 AND i.branch_id=ANY($2::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF i':''}`,[uuid(id),ctx.branchIds])).rows[0];if(!row)fail('NOT_FOUND',404,'Purchase issuance not found');return mapRow(row);
}
export async function issueEvent(c:PoolClient,ctx:RequestContext,id:string,action:string,reason:string){
 // Recovery must fence retained effects even when the branch has since been disabled.
 // Tenant/entity RLS and the explicitly supplied branch scope still apply; public reads remain active-branch only.
 const row=(await c.query('SELECT * FROM roof_ops.purchase_issue WHERE id=$1 AND branch_id=ANY($2::uuid[])',[uuid(id),ctx.branchIds])).rows[0];if(!row)fail('NOT_FOUND',404,'Scoped issuance history unavailable');const issue:V=mapRow(row),eventId=randomUUID();await c.query('INSERT INTO roof_ops.purchase_issue_event(tenant_id,entity_id,id,issue_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...scope(ctx),eventId,id,issue.revision,action,reason,ctx.subject,ctx.requestId,issue,proposalHash(issue)]);return {issue,eventId};}
export async function changeIssue(c:PoolClient,ctx:RequestContext,id:string,changes:V,action:string,reason:string){const allowed=['state','dispatched','attempts','lease_id','lease_until','worker_id','receipt','error_code'];if(Object.keys(changes).some(k=>!allowed.includes(k)))throw Error('Invalid internal issuance changes');const entries=Object.entries(changes);await c.query(`UPDATE roof_ops.purchase_issue SET ${entries.length?entries.map(([k],i)=>k+'=$'+(i+2)).join(',')+',':''}revision=revision+1,updated_at=clock_timestamp() WHERE id=$1`,[id,...entries.map(([,v])=>v!==null&&typeof v==='object'&&!(v instanceof Date)?JSON.stringify(v):v)]);return issueEvent(c,ctx,id,action,reason);}
async function authority(c:PoolClient,ctx:RequestContext,branchId:string,total:string){requireGrant(ctx,'purchasing:authorize',branchId);const row=(await c.query('SELECT * FROM roof_ops.lock_purchase_authority($1,$2)',[ctx.subject,branchId])).rows[0];if(!row||!row.synthetic||row.currency!=='USD'||BigInt(row.limit_cents)<BigInt(total))fail('PURCHASE_LIMIT_EXCEEDED',403,'A current branch spending assignment must cover this exact purchase total');return mapRow(row);}
async function ordered(c:PoolClient,ctx:RequestContext,id:string){const hint=await issueRow(c,ctx,id),purchase=await fetchPurchase(c,ctx,hint.purchaseId,'order',true),issue=await issueRow(c,ctx,id,true);return {purchase,issue};}
function pinned(issue:V,p:V){if(p.state!=='prepared'||p.revision!==issue.purchaseRevision||proposalHash(p)!==issue.purchaseSha256||stableJSON(p)!==stableJSON(issue.purchaseSnapshot)||proposalHash(issue.payload)!==issue.payloadSha256||stableJSON(supplierPayload(p,issue.id,issue.payload.document.purchaseOrderNumber))!==stableJSON(issue.payload))fail('ISSUANCE_INTEGRITY',503,'Exact prepared purchasing evidence differs from authorization');}
async function originalAuthority(c:PoolClient,ctx:RequestContext,t:V){
 const m=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[t.authorizedBy,...scope(ctx)])).rows[0];
 if(!m||!m.branch_ids.includes(t.branchId)||![...issuanceReads,'purchasing:authorize'].every(g=>m.grants.includes(g)))fail('AUTHORITY_REVOKED',409,'Original purchase authorizer assignment is no longer current');
 const a=await authority(c,{...ctx,subject:m.id,branchIds:m.branch_ids,grants:m.grants},t.branchId,t.payload.document.totalCents);if(a.id!==t.authorityId||stableJSON(a)!==stableJSON(t.authoritySnapshot))fail('AUTHORITY_REVOKED',409,'Purchase spending assignment changed');
}
export async function issuanceRead(pool:Pool,ctx:RequestContext,kind:'settings'|'list'|'get'|'events',q:V={},o:IssuanceOptions={}){
 purchasingAccess(ctx);return withScope(pool,ctx,async c=>{
  if(kind==='settings'){const authorities=(await c.query('SELECT branch_id,limit_cents,currency,synthetic FROM roof_ops.purchase_authority WHERE member_id=$1 AND branch_id=ANY($2::uuid[]) AND disabled_at IS NULL',[uuidPattern.test(ctx.subject)?ctx.subject:null,ctx.branchIds])).rows.map(mapRow);return {authorizationEnabled:!!o.syntheticAuthorization&&o.adapter?.mode==='synthetic',adapterConfigured:!!o.adapter,mode:o.adapter?.mode??null,productionEnabled:false,authorities};}
  if(kind==='get')return issueRow(c,ctx,q.id);
  const limit=Number(q.limit??100);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('INVALID_REQUEST',400,'Limit must be 1 to 100');
  if(kind==='list'){await fetchPurchase(c,ctx,q.id,'order');if(q.afterId)uuid(q.afterId);const rows=(await c.query('SELECT id FROM roof_ops.purchase_issue WHERE purchase_id=$1 AND($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3',[q.id,q.afterId??null,limit+1])).rows,records=[];for(const r of rows.slice(0,limit))records.push(await issueRow(c,ctx,r.id));return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};}
  const t=await issueRow(c,ctx,q.id),after=Number(q.afterVersion??0);if(!Number.isSafeInteger(after)||after<0)fail('INVALID_REQUEST',400,'Invalid event cursor');const rows=(await c.query('SELECT * FROM roof_ops.purchase_issue_event WHERE issue_id=$1 AND number>$2 ORDER BY number LIMIT $3',[t.id,after,limit+1])).rows,records=rows.slice(0,limit).map(mapRow);return {records,nextVersion:rows.length>limit?records.at(-1)!.number:null};
 });
}
export async function issuanceCommand(pool:Pool,ctx:RequestContext,o:IssuanceOptions,action:'authorize'|'enqueue'|'cancel'|'reconcile',id:string,expected:number,input:V,key:string){
 purchasingAccess(ctx);const grant=action==='authorize'?'purchasing:authorize':'purchasing:issue';requireGrant(ctx,grant);id=uuid(id);if(!Number.isSafeInteger(expected)||expected<1||typeof key!=='string'||!key||key.length>180||key.trim()!==key||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_REQUEST',400,'Positive revision and stable command key required');
 exact(input,action==='authorize'?['reason','sha256','acknowledgeSynthetic']:['reason']);const p:V={...input,reason:estimateText(input.reason,2000,true)};
 if(action==='authorize'&&(input.acknowledgeSynthetic!==true||typeof input.sha256!=='string'||! /^[a-f0-9]{64}$/.test(input.sha256)))fail('INVALID_REQUEST',400,'Acknowledge the exact prepared hash and synthetic authorization');
 const requestHash=proposalHash({action,id,expected,p});return tx(pool,ctx,async c=>{
  const current=await member(c,ctx,grant);await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['purchase-issue',...scope(ctx),ctx.subject,key])]);
  const receipt=(await c.query('SELECT * FROM roof_ops.purchase_issue_receipt WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];if(receipt){const i=await issueRow(c,current,receipt.issue_id);requireGrant(current,grant,i.branchId);if(receipt.request_hash!==requestHash)fail('IDEMPOTENCY_CONFLICT',409,'Key used for different issuance input');return {result:receipt.response,replayed:true};}
  await gate(c,o);let event:{issue:V;eventId:string};
  if(action==='authorize'){
   const r=await fetchPurchase(c,current,id,'order',true);requireGrant(current,grant,r.branchId);if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Prepared purchase changed');if(r.state!=='prepared')fail('INVALID_STATE',409,'Only independently prepared purchases can be authorized');if([r.preparedBy,r.reviewedBy].includes(ctx.subject))fail('SEPARATE_REVIEWER_REQUIRED',403,'A different user from the drafter and preparation reviewer must authorize issuance');if(proposalHash(r)!==p.sha256)fail('PREVIEW_CONFLICT',409,'Review the exact prepared purchase');
   const version=await assertCurrentPurchase(c,current,r),a=await authority(c,current,r.branchId,r.data.calculation.totalCents);if(!r.source.vendor.data.email)fail('SUPPLIER_DESTINATION_REQUIRED',422,'A reviewed supplier email is required');
   const number=(await purchaseOrderNumbers(c,[r.id])).get(r.id)!;
   const issueId=randomUUID(),payload=supplierPayload(r,issueId,number);await c.query("INSERT INTO roof_ops.purchase_issue(tenant_id,entity_id,id,branch_id,purchase_id,purchase_revision,purchase_version_id,purchase_sha256,purchase_snapshot,authority_id,authority_snapshot,authorized_by,adapter,payload,payload_sha256,identity,state,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'authorized',1)",[...scope(ctx),issueId,r.branchId,r.id,r.revision,version.id,proposalHash(r),r,a.id,a,ctx.subject,descriptor(o.adapter!),payload,proposalHash(payload),payload.identity]);event=await issueEvent(c,current,issueId,'authorize',p.reason);
  }else{
   const {purchase,issue:t}=await ordered(c,current,id);requireGrant(current,grant,t.branchId);if(t.revision!==expected)fail('REVISION_CONFLICT',409,'Issuance changed; refresh');
   if(action==='cancel'){if(t.dispatched||!['authorized','queued','blocked'].includes(t.state))fail('SUPPLIER_CANCELLATION_REQUIRED',409,'Dispatch has begun or issuance is frozen; supplier reconciliation is required before any change');event=await changeIssue(c,current,t.id,{state:'cancelled',lease_id:null,lease_until:null,error_code:null},'cancel',p.reason);}
   else if(action==='enqueue'){if(t.state!=='authorized')fail('INVALID_STATE',409,'Only an authorized purchase can be queued');pinned(t,purchase);await assertCurrentPurchase(c,current,purchase);await originalAuthority(c,current,t);event=await changeIssue(c,current,t.id,{state:'queued'},'enqueue',p.reason);}
   else{if(!['uncertain','sent'].includes(t.state)||!t.dispatched)fail('INVALID_STATE',409,'Only uncertain or sent effects can be reconciled for supplier acknowledgment');event=await changeIssue(c,current,t.id,{state:'queued',attempts:0,error_code:null},'reconcile',p.reason);}
  }
  const result={...event};await c.query('INSERT INTO roof_ops.purchase_issue_receipt(tenant_id,entity_id,subject,key,request_hash,issue_id,event_id,response) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[...scope(ctx),ctx.subject,key,requestHash,event.issue.id,event.eventId,result]);return {result,replayed:false};
 });
}
export type IssueLease={issueId:string;leaseId:string;lookupOnly:boolean};
export async function claimIssue(pool:Pool,ctx:RequestContext,o:IssuanceOptions,id:string,leaseMs=30000){
 if(!Number.isSafeInteger(leaseMs)||leaseMs<100||leaseMs>300000)fail('INVALID_REQUEST',400,'Bounded worker lease required');return tx(pool,ctx,async c=>{
  const current=await member(c,ctx,'purchasing:issue-work');await gate(c,o);const {purchase,issue:t}=await ordered(c,current,id);requireGrant(current,'purchasing:issue-work',t.branchId);
  if(!(t.state==='queued'||t.state==='processing'&&Date.parse(t.leaseUntil)<=Date.now()))return {issue:t,lease:null};
  if(stableJSON(t.adapter)!==stableJSON(descriptor(o.adapter!)))fail('ADAPTER_CHANGED',409,'Reconcile with the original supplier adapter');
  try{pinned(t,purchase);if(!t.dispatched){await assertCurrentPurchase(c,current,purchase);await originalAuthority(c,current,t);}}catch(e){if(!(e instanceof ApiError))throw e;const e2=await changeIssue(c,current,t.id,{state:t.dispatched?'uncertain':'blocked',lease_id:null,lease_until:null,error_code:e.code},'blocked',e.message);return {issue:e2.issue,lease:null};}
  if(t.attempts>=3){const e=await changeIssue(c,current,t.id,{state:t.dispatched?'uncertain':'blocked',lease_id:null,lease_until:null,error_code:'ATTEMPTS_EXHAUSTED'},'blocked','Bounded attempts exhausted');return {issue:e.issue,lease:null};}
  const leaseId=randomUUID(),now=(await c.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
  const e=await changeIssue(c,current,t.id,{state:'processing',dispatched:true,attempts:t.attempts+1,lease_id:leaseId,lease_until:new Date(now.getTime()+leaseMs),worker_id:ctx.subject,error_code:null},t.dispatched?'claim_lookup':'dispatch','Dispatch boundary persisted before external call; future attempts are lookup-only');
  return {issue:e.issue,lease:{issueId:t.id,leaseId,lookupOnly:t.dispatched} as IssueLease};
 });
}
export async function executeIssue(pool:Pool,ctx:RequestContext,o:IssuanceOptions,lease:IssueLease){
 const timeout=o.timeoutMs??10000;if(!Number.isSafeInteger(timeout)||timeout<10||timeout>30000)fail('INVALID_REQUEST',400,'Bounded adapter timeout required');
 const input=await tx(pool,ctx,async c=>{const current=await member(c,ctx,'purchasing:issue-work');await gate(c,o);const {purchase,issue:t}=await ordered(c,current,lease.issueId);requireGrant(current,'purchasing:issue-work',t.branchId);if(t.state!=='processing'||t.leaseId!==lease.leaseId||t.workerId!==ctx.subject||Date.parse(t.leaseUntil)<=Date.now())return null;if(stableJSON(t.adapter)!==stableJSON(descriptor(o.adapter!)))fail('ADAPTER_CHANGED',409,'Original supplier adapter required');
  // A lease may be executed only once: durable claim events decide submit versus lookup.
  const claim=(await c.query('SELECT action FROM roof_ops.purchase_issue_event WHERE issue_id=$1 AND number=$2',[t.id,t.revision])).rows[0];if(!claim||!['dispatch','claim_lookup'].includes(claim.action))return null;
  if(claim.action==='dispatch')try{pinned(t,purchase);await assertCurrentPurchase(c,current,purchase);await originalAuthority(c,current,t);}catch(e){if(!(e instanceof ApiError))throw e;await changeIssue(c,current,t.id,{state:'uncertain',lease_id:null,lease_until:null,error_code:e.code},'blocked','Authority or source changed at call boundary; retain lookup-only identity');return null;}
  const e=await changeIssue(c,current,t.id,{},'call_started','Claim consumed; duplicate execution cannot repeat external submission');return {t:e.issue,lookupOnly:claim.action==='claim_lookup'};});
 if(!input)return {fenced:true};
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,receipt:SupplierReceipt|null=null,error='SUPPLIER_RESPONSE_UNCERTAIN';
 try{const call=input.lookupOnly?o.adapter!.lookup(input.t.payload,controller.signal):o.adapter!.submit(input.t.payload,controller.signal);receipt=await Promise.race([call,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},timeout);})]);if(receipt)validateReceipt(input.t.payload,o.adapter!,receipt);else error='SUPPLIER_NOT_OBSERVED';}
 catch{receipt=null;}finally{clearTimeout(timer);}
 return tx(pool,ctx,async c=>{const current=await member(c,ctx,'purchasing:issue-work'),{issue:t}=await ordered(c,current,lease.issueId);requireGrant(current,'purchasing:issue-work',t.branchId);if(t.state!=='processing'||t.leaseId!==lease.leaseId||t.workerId!==ctx.subject||Date.parse(t.leaseUntil)<=Date.now())return {fenced:true};const e=await changeIssue(c,current,t.id,{state:receipt?receipt.status:'uncertain',receipt:receipt??t.receipt,lease_id:null,lease_until:null,error_code:receipt?null:error},receipt?'receipt':'uncertain',receipt?'Verified supplier transport receipt retained; no financial posting':'Outcome unresolved; lookup original identity only');return {fenced:false,issue:e.issue};});
}
export async function runIssue(pool:Pool,ctx:RequestContext,o:IssuanceOptions,id:string){const claimed=await claimIssue(pool,ctx,o,id);return claimed.lease?executeIssue(pool,ctx,o,claimed.lease):{fenced:false,issue:claimed.issue};}
export async function resolveIssueWorker(pool:Pool,id:string):Promise<RequestContext>{const m=(await pool.query('SELECT * FROM roof_ops.identity_member WHERE id=$1 AND disabled_at IS NULL',[uuid(id)])).rows[0];if(!m)fail('FORBIDDEN',403,'Explicit issuance worker membership required');const ctx={subject:m.id,tenantId:m.tenant_id,entityId:m.entity_id,branchIds:m.branch_ids,grants:m.grants,requestId:randomUUID()};for(const g of issuanceWorkerGrants)requireGrant(ctx,g);return ctx;}
