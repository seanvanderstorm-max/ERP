import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {exact,estimateText as text} from '../estimates/calculation.js';
import {uuid} from '../production/calculation.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {financeProof} from '../finance/packet.js';
import {balanced} from '../shadow/packet.js';
import {disbursementShadowJournals,disbursementShadowLines} from '../disbursement-shadow/packet.js';
import {acceptedSupplierDeclaration,vendorStatementOpening} from './opening.js';

export const kinds=['reconciliation','statement'];
export const engine='supplier-statement-v1';
const n=(v:unknown)=>BigInt(String(v??'0'));
const s=(v:bigint)=>v.toString();
const isoDay=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const bad=(message:string):never=>fail('VENDOR_STATEMENT_INTEGRITY',503,message);

export function normalizeVendorStatement(kind:string,d:V){
 exact(d,['title','vendorId','cutoff','notes','documents']);
 if(!kinds.includes(kind)||!Array.isArray(d.documents)||!d.documents.length||d.documents.length>30)fail('INVALID_VENDOR_STATEMENT',400,'Supported kind and bounded private evidence required');
 if(!isoDay(d.cutoff)||d.cutoff>new Date().toISOString().slice(0,10))fail('VENDOR_STATEMENT_CUTOFF',422,'Explicit nonfuture cutoff date required');
 const documents=d.documents.map((p:V)=>{exact(p,['jobId','documentId','versionId']);return {jobId:uuid(p.jobId),documentId:uuid(p.documentId),versionId:uuid(p.versionId)};});
 if(new Set(documents.map((p:V)=>p.versionId)).size!==documents.length)fail('INVALID_VENDOR_STATEMENT',400,'Duplicate private evidence');
 return {title:text(d.title,200,true),vendorId:uuid(d.vendorId),cutoff:d.cutoff,notes:text(d.notes,4000,false),documents};
}

export async function vendorStatementRetained(c:PoolClient,r:V){
 const v=(await c.query('SELECT * FROM roof_ops.vendor_statement_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];
 if(!v||v.snapshot_sha256!==proposalHash(r)||stableJSON(v.snapshot)!==stableJSON(r))bad('Supplier statement root differs from immutable history');
 let effective=null;
 if(r.effectiveRevision){const e=(await c.query('SELECT * FROM roof_ops.vendor_statement_version WHERE record_id=$1 AND number=$2',[r.id,r.effectiveRevision])).rows[0];if(!e||e.action!=='accept'||e.snapshot.state!=='accepted'||e.snapshot.effectiveRevision!==e.number||proposalHash(e.snapshot)!==e.snapshot_sha256)bad('Independent supplier statement acceptance is missing');effective={id:r.id,versionId:e.id,sha256:e.snapshot_sha256,snapshot:e.snapshot};}
 return {id:r.id,root:r,effective};
}

/** Preserve the original journal payload. The additional sourceSnapshot supplies the immutable bill/credit identity absent from AP journals. */
export async function apStatementJournals(c:PoolClient){
 const raw=(await c.query('SELECT * FROM roof_ops.shadow_journal ORDER BY created_at,id')).rows as V[],byId=new Map(raw.map(j=>[j.id,j])),sources=new Map<string,V>(),rows:V[]=[];
 for(const j of raw){
  const p=j.payload;
  if(!p||proposalHash(p)!==j.sha256)bad('Supplier A/P journal hash mismatch');
  balanced(p.rows);
  let retained=sources.get(j.source_version_id);
  if(!retained){const v=(await c.query('SELECT * FROM roof_ops.payable_version WHERE id=$1',[j.source_version_id])).rows[0];if(!v||v.action!=='accept'||v.record_id!==j.source_id||v.snapshot?.state!=='accepted'||v.snapshot?.effectiveRevision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256||v.snapshot_sha256!==p.source?.sha256)bad('Posted payable source history is missing or altered');retained=v as V;sources.set(j.source_version_id,retained);}
  if(new Date(retained.created_at)>new Date(j.created_at))bad('Supplier A/P journal predates its accepted payable source');
  const source=retained.snapshot as V;
  if(source.id!==j.source_id||!['bill','credit'].includes(source.kind)||p.source?.id!==j.source_id||p.source?.versionId!==j.source_version_id||p.source?.sha256!==proposalHash(source)||p.sourceDocumentId!==source.data.sourceId)bad('Posted payable source identity mismatch');
  const sourceRecord=source.packet.source?.effective?.snapshot,vendorId=sourceRecord?.data?.vendorId;
  if(!vendorId||source.packet.vendor?.id!==vendorId)bad('Posted payable vendor identity mismatch');
  let expected:V[];
  if(j.kind==='reversal'){
   const target=byId.get(j.target_id);
   if(!target||target.kind==='reversal'||proposalHash(target.payload)!==target.sha256||target.source_id!==j.source_id||target.source_version_id!==j.source_version_id||stableJSON(target.payload.source)!==stableJSON(p.source)||new Date(target.created_at)>new Date(j.created_at))bad('Supplier A/P reversal target is missing, altered or later than its reversal');
   expected=target!.payload.rows.map((l:V)=>({...l,debitCents:l.creditCents,creditCents:l.debitCents}));
  }else{
   if(!['entry','replacement'].includes(j.kind)||p.accountingDate!==source.data.accountingDate)bad('Posted payable accounting date mismatch');
   expected=source.packet.calculation.rows.map((l:V)=>({...l,jobId:sourceRecord.jobId,branchId:sourceRecord.branchId,vendorId,sourceId:source.data.sourceId}));
  }
  if(stableJSON(expected)!==stableJSON(p.rows)||p.rows.some((l:V)=>l.vendorId!==vendorId))bad('Supplier A/P journal lines differ from their immutable source');
  rows.push({...j,sourceSnapshot:source});
 }
 const reversed=new Set<string>(rows.filter(j=>j.kind==='reversal').map(j=>j.target_id));
 return {rows,active:rows.filter(j=>j.kind!=='reversal'&&!reversed.has(j.id)),reversed};
}

/** Verify payment source versions and derived lines before using the immutable journal payloads in a new statement. */
export async function paymentStatementJournals(c:PoolClient){
 const result=await disbursementShadowJournals(c),rows=result.rows as V[],byId=new Map(rows.map(j=>[j.id,j]));
 for(const j of rows){const p=j.payload,v=(await c.query('SELECT * FROM roof_ops.disbursement_version WHERE id=$1',[j.source_version_id])).rows[0];if(!v||v.action!=='accept'||v.record_id!==j.source_id||v.snapshot?.state!=='accepted'||v.snapshot?.effectiveRevision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256||p.source?.id!==j.source_id||p.source?.versionId!==j.source_version_id||p.source?.sha256!==v.snapshot_sha256||v.snapshot.kind!==p.sourceKind||v.snapshot.data.vendorId!==p.vendor?.id||new Date(v.created_at)>new Date(j.created_at))bad('Supplier payment source history is missing, altered or later than its journal');let expected;
  if(j.kind==='reversal'){const target=byId.get(j.target_id);if(!target||target.kind==='reversal'||target.source_id!==j.source_id||target.source_version_id!==j.source_version_id||stableJSON(target.payload.source)!==stableJSON(p.source)||new Date(target.created_at)>new Date(j.created_at))bad('Supplier payment reversal source or chronology mismatch');expected=target!.payload.rows.map((l:V)=>({...l,debitCents:l.creditCents,creditCents:l.debitCents}));}
  else expected=disbursementShadowLines(v.snapshot,p.policyData);
  if(stableJSON(expected)!==stableJSON(p.rows))bad('Supplier payment journal lines differ from their immutable source');
 }
 return result;
}

/** Pure cutoff calculation over verified journal inputs. Later-dated reversals are disclosed without changing the earlier balance. */
export function vendorActivity(vendorId:string,cutoff:string,ap:{rows:V[]},payments:{rows:V[]}){
 const activity:V[]=[],excluded:V[]=[],bills=new Map<string,V>(),credits=new Map<string,V>();
 const bal={billRecognized:0n,vendorCreditRecognized:0n,paymentRecognized:0n,paymentApplied:0n,vendorCreditApplied:0n,apMovement:0n};
 const order=(a:V,b:V)=>new Date(a.created_at).getTime()-new Date(b.created_at).getTime()||(a.id<b.id?-1:a.id>b.id?1:0),apRows=[...ap.rows].sort(order),paymentRows=[...payments.rows].sort(order);
 const reversalSets=(rows:V[])=>{const at=new Set<string>(),later=new Set<string>();for(const j of rows)if(j.kind==='reversal'&&j.target_id)(j.payload.accountingDate<=cutoff?at:later).add(j.target_id);return {at,later};};
 const apRev=reversalSets(apRows),payRev=reversalSets(paymentRows),paymentById=new Map(paymentRows.map(j=>[j.id,j])),apById=new Map(apRows.map(j=>[j.id,j]));
 const push=(line:V)=>(line.accountingDate<=cutoff?activity:excluded).push(line);
 for(const j of apRows){
  const p=j.payload,source=j.sourceSnapshot as V;
  if(!(p.rows as V[]).some(l=>l.vendorId===vendorId))continue;
  const amount=(p.rows as V[]).filter(l=>l.vendorId===vendorId&&l.component==='ap_control').reduce((t,l)=>t+n(l.creditCents)-n(l.debitCents),0n),sourceKind=source.kind,reversedAt=apRev.at.has(j.id);
  const line={ledger:'ap',journalId:j.id,sha256:j.sha256,kind:j.kind==='reversal'?'reversal':sourceKind==='bill'?'bill_recognition':'credit_recognition',sourceKind,sourceId:j.source_id,sourceVersionId:j.source_version_id,targetJournalId:j.target_id??null,accountingDate:p.accountingDate,reference:source.packet?.calculation?.reference??source.data.reference??null,jobId:source.packet?.source?.effective?.snapshot?.jobId??null,branchId:source.packet?.source?.effective?.snapshot?.branchId??null,apCents:s(amount),reversed:reversedAt,reversedAfterCutoff:apRev.later.has(j.id)};
  push(line);if(line.accountingDate>cutoff)continue;bal.apMovement+=amount;if(j.kind==='reversal'||reversedAt)continue;
  if(sourceKind==='bill'){bal.billRecognized+=amount;bills.set(j.id,{payableId:j.source_id,payableVersionId:j.source_version_id,journalId:j.id,reference:line.reference,accountingDate:p.accountingDate,dueDate:source.packet?.calculation?.dueDate??source.data.dueDate??null,billed:amount,paymentApplied:0n,vendorCreditApplied:0n,allocations:[]});}
  else{bal.vendorCreditRecognized-=amount;credits.set(j.id,{payableId:j.source_id,payableVersionId:j.source_version_id,journalId:j.id,reference:line.reference,accountingDate:p.accountingDate,recognized:-amount,allocated:0n});}
 }
 const activePayments=new Map(paymentRows.filter(j=>j.payload.vendor?.id===vendorId&&j.payload.accountingDate<=cutoff&&j.kind!=='reversal'&&!payRev.at.has(j.id)&&j.payload.sourceKind==='payment').map(j=>[j.id,j]));
 for(const j of paymentRows){
  const p=j.payload;if(p.vendor?.id!==vendorId)continue;
  const amount=n(p.debitCents),reversedAt=payRev.at.has(j.id),active=j.kind!=='reversal'&&!reversedAt,kind=j.kind==='reversal'?'reversal':p.sourceKind==='payment'?'payment_recognition':p.fundingKind==='payment'?'payment_application':'credit_application',apMovement=(p.rows as V[]).filter(l=>['bill_ap','credit_ap'].includes(l.component)).reduce((t,l)=>t+n(l.creditCents)-n(l.debitCents),0n);
  const line:V={ledger:'payment',journalId:j.id,sha256:j.sha256,kind,sourceKind:p.sourceKind,fundingKind:p.fundingKind??null,sourceId:j.source_id,sourceVersionId:j.source_version_id,targetJournalId:j.target_id??null,accountingDate:p.accountingDate,fundingId:p.funding?.id??(p.sourceKind==='payment'?j.source_id:null),amountCents:s(amount),apCents:s(apMovement),reversed:reversedAt,reversedAfterCutoff:payRev.later.has(j.id),invalidDependency:false,dependencyAfterCutoff:false};
  push(line);if(line.accountingDate>cutoff)continue;bal.apMovement+=apMovement;if(!active)continue;
  if(p.sourceKind==='payment'){bal.paymentRecognized+=amount;continue;}
  const dependency=(found:boolean,journal:V|undefined)=>{if(found)return;if(journal&&journal.payload.accountingDate>cutoff)line.dependencyAfterCutoff=true;else line.invalidDependency=true;};
  if(p.fundingKind==='payment'){const fundingId=p.paymentPosting?.id??p.funding?.journal?.id,posted=activePayments.get(fundingId);dependency(!!posted&&posted.source_id===p.funding?.id,paymentById.get(fundingId));}
  const fundingJournalId=p.funding?.journal?.id??null;
  for(const l of (p.rows as V[]).filter(l=>l.component==='bill_ap')){
   const applied=n(l.debitCents)-n(l.creditCents),bill=bills.get(l.apJournalId);dependency(!!bill,apById.get(l.apJournalId));
   const allocation={disbursementId:j.source_id,disbursementVersionId:j.source_version_id,journalId:j.id,fundingKind:p.fundingKind,fundingId:p.funding?.id??null,apJournalId:l.apJournalId,amountCents:s(applied),accountingDate:p.accountingDate,valid:!!bill};
   if(p.fundingKind==='payment'){bal.paymentApplied+=applied;if(bill){bill.paymentApplied+=applied;bill.allocations.push(allocation);}}
   else{bal.vendorCreditApplied+=applied;if(bill){bill.vendorCreditApplied+=applied;bill.allocations.push(allocation);}const credit=credits.get(fundingJournalId);if(credit)credit.allocated+=applied;else dependency(false,apById.get(fundingJournalId));}
  }
 }
 const billRows=[...bills.values()].map(b=>({payableId:b.payableId,payableVersionId:b.payableVersionId,journalId:b.journalId,reference:b.reference,accountingDate:b.accountingDate,dueDate:b.dueDate,billedCents:s(b.billed),paymentAppliedCents:s(b.paymentApplied),vendorCreditAppliedCents:s(b.vendorCreditApplied),remainingCents:s(BigInt(b.billed)-BigInt(b.paymentApplied)-BigInt(b.vendorCreditApplied)),allocations:b.allocations}));
 const creditRows=[...credits.values()].map(c=>({payableId:c.payableId,payableVersionId:c.payableVersionId,journalId:c.journalId,reference:c.reference,accountingDate:c.accountingDate,recognizedCents:s(c.recognized),allocatedCents:s(c.allocated),unallocatedCents:s(BigInt(c.recognized)-BigInt(c.allocated))}));
 const billRemaining=billRows.reduce((t,b)=>t+n(b.remainingCents),0n),unallocatedCredits=creditRows.reduce((t,c)=>t+n(c.unallocatedCents),0n),expectedAp=billRemaining-unallocatedCredits,difference=bal.apMovement-expectedAp;
 return {activity,excluded,bills:billRows,credits:creditRows,balances:{billRecognizedCents:s(bal.billRecognized),vendorCreditRecognizedCents:s(bal.vendorCreditRecognized),paymentRecognizedCents:s(bal.paymentRecognized),paymentAppliedCents:s(bal.paymentApplied),vendorCreditAppliedCents:s(bal.vendorCreditApplied),unappliedPaymentsCents:s(bal.paymentRecognized-bal.paymentApplied),unallocatedVendorCreditsCents:s(unallocatedCredits),billRemainingCents:s(billRemaining),apMovementCents:s(bal.apMovement)},control:{apMovementCents:s(bal.apMovement),billRemainingLessUnallocatedVendorCreditsCents:s(expectedAp),differenceCents:s(difference),matched:difference===0n}};
}

export async function sourceStatus(c:PoolClient,cutoff:string,activity:V[],excluded:V[]){
 const all=[...activity,...excluded],sources:V[]=[];
 for(const [ledger,table] of [['ap','payable'],['payment','disbursement']] as const){const ids=[...new Set(all.filter(l=>l.ledger===ledger).map(l=>l.sourceId))];if(!ids.length)continue;const rows=(await c.query(`SELECT r.id,r.kind,r.state,r.effective_revision,v.id version_id FROM roof_ops.${table}_record r LEFT JOIN roof_ops.${table}_version v ON v.record_id=r.id AND v.number=r.effective_revision WHERE r.id=ANY($1::uuid[]) ORDER BY r.id`,[ids])).rows;
  if(rows.length!==ids.length)bad('A posted supplier statement source is missing');
  for(const r of rows){const lines=all.filter(l=>l.ledger===ledger&&l.sourceId===r.id),posted=lines.find(l=>l.kind!=='reversal'&&!l.reversed&&!l.reversedAfterCutoff)??lines.find(l=>l.kind!=='reversal'&&!l.reversed);sources.push({ledger,id:r.id,kind:r.kind,state:r.state,versionId:r.version_id??null,journalId:posted?.journalId??null,status:r.state!=='accepted'?'pending_correction':!posted?'reversed':posted.accountingDate>cutoff?'posted_after_cutoff':posted.sourceVersionId===r.version_id?'current_version_posted':'current_version_unposted'});}
 }
 return {sources,pendingCorrectionCount:sources.filter(x=>x.status==='pending_correction').length,reversedCount:sources.filter(x=>x.status==='reversed').length,pendingReplacementCount:sources.filter(x=>x.status==='current_version_unposted').length,postedAfterCutoffCount:sources.filter(x=>x.status==='posted_after_cutoff').length,invalidDependencyCount:activity.filter(l=>l.invalidDependency).length,dependencyAfterCutoffCount:activity.filter(l=>l.dependencyAfterCutoff).length};
}

export async function vendorStatementPacket(c:PoolClient,ctx:RequestContext,kind:string,data:V,clean=false):Promise<V>{
 const documents=[];for(const d of data.documents)documents.push(await financeProof(c,ctx,d,clean));
 const raw=(await c.query("SELECT * FROM roof_ops.purchase_record WHERE id=$1 AND kind='vendor' AND state='active' FOR SHARE",[data.vendorId])).rows[0];
 if(!raw||!ctx.branchIds.includes(raw.branch_id))fail('VENDOR_STATEMENT_VENDOR',422,'Current active supplier in an authorized branch required');
 const current=mapRow(raw) as V,v=(await c.query('SELECT * FROM roof_ops.purchase_version WHERE record_id=$1 AND number=$2',[current.id,current.revision])).rows[0];
 if(!v||v.snapshot_sha256!==proposalHash(current)||stableJSON(v.snapshot)!==stableJSON(current))bad('Current supplier differs from immutable history');
 const vendor={id:current.id,name:current.data.name,revision:current.revision,branchId:current.branchId,versionId:v.id,sha256:v.snapshot_sha256,snapshot:v.snapshot},ap=await apStatementJournals(c),payments=await paymentStatementJournals(c),view=vendorActivity(vendor.id,data.cutoff,ap,payments),decl=await acceptedSupplierDeclaration(c);
 if(decl)requireGrant(ctx,'openings:read');
 const opening=vendorStatementOpening(decl,vendor.id,data.cutoff,view.balances,ap,payments),status=await sourceStatus(c,data.cutoff,view.activity,view.excluded);
 const basis={engine,kind,entityId:ctx.entityId,currency:'USD',purpose:'synthetic_supplier_statement',bookAuthority:'quickbooks',externalRelease:false,productionBalance:false,openingBalanceKnown:opening.applied===true,externallyReconciled:false,delivered:false,vendor,cutoff:data.cutoff,documents,journals:[...view.activity,...view.excluded].map(l=>({ledger:l.ledger,id:l.journalId,sha256:l.sha256})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),...view,opening,sourceStatus:status};
 return {...basis,basisSha256:proposalHash(basis)};
}

export function assertVendorStatementReview(data:V,fresh:V){
 if(fresh.vendor.id!==data.vendorId||fresh.cutoff!==data.cutoff)bad('Supplier statement basis identity mismatch');
 if(!fresh.documents.length||fresh.documents.some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision))fail('VENDOR_STATEMENT_PROOF',422,'Current clean private statement evidence required');
}
