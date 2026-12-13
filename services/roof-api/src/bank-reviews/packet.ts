import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {mapRow} from '../records/repository.js';
import {financeProof} from '../finance/packet.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {bankPreparationRetained,bankPreparationPacket,bankBookRows,integratedBankLedgerMode} from '../bank-preparation/packet.js';
import {bankReviewCalculation} from './calculation.js';

export const engine='bank-review-v1';
const bad=(message:string):never=>fail('BANK_REVIEW_INTEGRITY',503,message);
export async function bankReviewRetained(c:PoolClient,r:V){
 const v=(await c.query('SELECT * FROM roof_ops.bank_review_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];
 if(!v||proposalHash(r)!==v.snapshot_sha256||stableJSON(r)!==stableJSON(v.snapshot))bad('Bank review root differs from immutable history');
 let effective=null;
 if(r.effectiveRevision){const e=(await c.query('SELECT * FROM roof_ops.bank_review_version WHERE record_id=$1 AND number=$2',[r.id,r.effectiveRevision])).rows[0];if(!e||e.action!=='accept'||e.snapshot.state!=='accepted'||e.snapshot.effectiveRevision!==e.number||proposalHash(e.snapshot)!==e.snapshot_sha256)bad('Bank review independent acceptance missing');effective={id:r.id,versionId:e.id,sha256:e.snapshot_sha256,snapshot:e.snapshot};}
 return {id:r.id,root:r,effective};
}

export const bookKey=(r:V)=>'book:'+r.ledger+':'+r.journalId;
export function bankFinancialFacts(rows:V[],cutoff:string){return rows.filter(r=>r.accountingDate<=cutoff).map(r=>({ledger:r.ledger,journalId:r.journalId,sha256:r.sha256,kind:r.kind,targetJournalId:r.targetJournalId,sourceId:r.sourceId,sourceVersionId:r.sourceVersionId,accountingDate:r.accountingDate,amountCents:r.amountCents})).sort((a,b)=>bookKey(a).localeCompare(bookKey(b)));}
export async function reviewBookRows(c:PoolClient,code:string,profileId:string,cutoff:string,asOf?:string,mode='legacy'){return (await bankBookRows(c,code,profileId,cutoff,undefined,asOf,mode)).filter(r=>r.accountingDate<=cutoff).map(({reversedAfterCutoff,...r})=>r);}

async function currentPreparation(c:PoolClient,id:string,versionId:string,kind:string){
 const raw=(await c.query('SELECT * FROM roof_ops.bank_preparation_record WHERE id=$1 FOR SHARE',[id])).rows[0];
 if(!raw||raw.kind!==kind)fail('BANK_REVIEW_SOURCE',422,'Select the required accepted bank preparation');
 const r=await bankPreparationRetained(c,mapRow(raw));
 if(r.root.state!=='accepted'||r.effective?.versionId!==versionId)fail('BANK_REVIEW_SOURCE_CHANGED',409,'Exact current independently accepted bank preparation without pending correction required');
 return r.effective!;
}
async function currentReview(c:PoolClient,id:string,versionId:string){
 const raw=(await c.query('SELECT * FROM roof_ops.bank_review_record WHERE id=$1 FOR SHARE',[id])).rows[0];
 if(!raw)fail('BANK_REVIEW_PREVIOUS',422,'Select the preceding accepted bank review');
 const r=await bankReviewRetained(c,mapRow(raw));
 if(r.root.state!=='accepted'||r.effective?.versionId!==versionId)fail('BANK_REVIEW_SOURCE_CHANGED',409,'The exact preceding review must remain independently accepted without pending correction');
 return r.effective!;
}
export async function bankReviewSource(c:PoolClient,ctx:RequestContext,id:string,versionId:string,clean:boolean,live:boolean){
 const source=await currentPreparation(c,id,versionId,'reconciliation'),p=source.snapshot.packet;
 const imported=await currentPreparation(c,p.import.id,p.import.versionId,'import');
 if(stableJSON(imported)!==stableJSON(p.import))bad('Reconciliation import pin differs from its accepted source');
 if(live){const fresh=await bankPreparationPacket(c,ctx,'import',imported.snapshot.data,clean,imported.id);if(stableJSON(fresh)!==stableJSON(imported.snapshot.packet))fail('BANK_REVIEW_SOURCE_CHANGED',409,'Refresh and independently review changed statement evidence or bank policy');}
 return source;
}

async function peerChecks(c:PoolClient,data:V,p:V,recordId:string|null){
 const raw=(await c.query("SELECT * FROM roof_ops.bank_review_record WHERE state<>'voided' AND($1::uuid IS NULL OR id<>$1) ORDER BY id",[recordId])).rows;
 const claims:V[]=[];
 for(const row of raw){
  const r=mapRow(row) as V,retained=await bankReviewRetained(c,r),history=(await c.query('SELECT * FROM roof_ops.bank_review_version WHERE record_id=$1 ORDER BY number',[r.id])).rows;
  if(history.length!==r.revision||history.some((v,i)=>v.number!==i+1||v.snapshot?.id!==r.id||v.snapshot?.revision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256))bad('Peer bank review reservation history altered');
  if(r.data.reconciliationId===data.reconciliationId)fail('BANK_REVIEW_DUPLICATE',409,'Revise the retained review for this reconciliation');
  if(data.previousReviewId&&r.data.previousReviewId===data.previousReviewId)fail('BANK_REVIEW_FORK',409,'A predecessor may have only one retained successor');
  if(!data.previousReviewId&&!r.data.previousReviewId&&r.packet.profile.id===p.profile.id&&r.packet.bankAccountCode===p.bankAccountCode)fail('BANK_REVIEW_FORK',409,'Continue the existing review chain for this bank control');
  // Pending corrections retain both the accepted and proposed reservations. An independently
  // accepted correction supersedes old proposals without deleting their immutable history.
  claims.push(r,...(retained.effective?[retained.effective.snapshot]:[]));
 }
 const usedBank=new Set(data.matches.map((m:V)=>m.bankKey)),usedBook=new Set([...data.matches.map((m:V)=>m.bookKey),...data.reversalPairs.flatMap((m:V)=>[m.bookKey,m.reversalKey]),...data.openingBookItems.map((m:V)=>bookKey(m))]);
 for(const r of claims){for(const m of r.data.matches)if(usedBank.has(m.bankKey)||usedBook.has(m.bookKey))fail('BANK_REVIEW_RESERVED',409,'A bank line or book entry is reserved by another current or accepted review');for(const m of r.data.reversalPairs)if(usedBook.has(m.bookKey)||usedBook.has(m.reversalKey))fail('BANK_REVIEW_RESERVED',409,'A proposed reversal pair is already reserved');}
 // P6D proposals remain separate and cannot also be claimed as initial/carry matches.
 for(const row of (await c.query("SELECT * FROM roof_ops.bank_preparation_record WHERE kind='reconciliation' AND state<>'voided' ORDER BY id")).rows){const retained=await bankPreparationRetained(c,mapRow(row));for(const r of [retained.root,...(retained.effective?[retained.effective.snapshot]:[])])for(const m of r.data.matches){const bk='bank:'+r.packet.import.versionId+':'+m.lineId;if(usedBank.has(bk)||usedBook.has(bookKey(m)))fail('BANK_REVIEW_RESERVED',409,'This item is already proposed in a retained Phase 6D reconciliation');}}
}

export async function bankReviewPacket(c:PoolClient,ctx:RequestContext,kind:string,data:V,clean=false,recordId:string|null=null):Promise<V>{
 const documents=[];for(const d of data.documents)documents.push(await financeProof(c,ctx,d,clean));
 const source=await bankReviewSource(c,ctx,data.reconciliationId,data.reconciliationVersionId,clean,true),sp=source.snapshot.packet,ip=sp.import.snapshot.packet;
 if(sp.bookLedgerMode!==integratedBankLedgerMode)fail('BANK_REVIEW_SOURCE_CHANGED',409,'Refresh and independently review the comparison with the current journal set before preparing a new review');
 const p:V={engine,kind,entityId:ctx.entityId,currency:'USD',purpose:'synthetic_bank_review',bookAuthority:'quickbooks',externalRelease:false,productionPosting:false,bankConnected:false,bankClearanceVerified:false,externallyReconciled:false,preparationReviewed:false,documents,sourceProofs:[],source,previous:null,policy:sp.policy,profile:sp.profile,chart:sp.chart,bankAccountCode:sp.bankAccountCode,accountLabel:sp.accountLabel,startsOn:ip.startsOn,endsOn:ip.endsOn};
 for(const d of [...sp.documents,...sp.sourceProofs])p.sourceProofs.push(await financeProof(c,ctx,d,clean));
 if(data.previousReviewId){
  const previous=await currentReview(c,data.previousReviewId,data.previousReviewVersionId);p.previous=previous;
  const seen=new Set<string>(recordId?[recordId]:[]);let at:V|null=previous;
  while(at){if(seen.has(at.id)||seen.size>=120)fail('BANK_REVIEW_CHAIN',422,'Review lineage must be acyclic and bounded');seen.add(at.id);const q:V=at.snapshot.packet;
   const retainedSource=await bankReviewSource(c,ctx,q.source.id,q.source.versionId,clean,false);
   if(stableJSON(retainedSource)!==stableJSON(q.source))bad('Predecessor reconciliation pin is altered');
   const historicalBooks=await reviewBookRows(c,q.bankAccountCode,q.profile.id,q.endsOn,undefined,integratedBankLedgerMode);
   if(stableJSON(bankFinancialFacts(historicalBooks,q.endsOn))!==stableJSON(bankFinancialFacts(q.source.snapshot.packet.bookRows,q.endsOn)))fail('BANK_REVIEW_SOURCE_CHANGED',409,'A predecessor has changed through-cutoff financial activity; correct and independently review its sources');
   const historicalMatches=[...q.source.snapshot.data.matches.map((m:V)=>({ledger:m.ledger,journalId:m.journalId})),...at.snapshot.data.matches.map((m:V)=>{const [,ledger,journalId]=m.bookKey.split(':');return {ledger,journalId};})];
   if(historicalMatches.some((m:V)=>!historicalBooks.find(r=>r.ledger===m.ledger&&r.journalId===m.journalId)?.eligible))fail('BANK_REVIEW_SOURCE_CHANGED',409,'A previously matched source has a pending correction or reversal; explicit source correction review is required before continuing');
   const preceding:V|null=q.previous?await currentReview(c,q.previous.id,q.previous.versionId):null;
   if(preceding&&stableJSON(preceding)!==stableJSON(q.previous))bad('Predecessor review pin is altered');
   at=preceding;
  }
  const pp=previous.snapshot.packet;
  for(const k of ['entityId','currency','bankAccountCode'])if(pp[k]!==p[k])fail('BANK_REVIEW_CHAIN',422,'Previous review must share entity, currency and bank control');
  if(pp.profile.id!==p.profile.id||pp.policy.id!==p.policy.id)fail('BANK_REVIEW_CHAIN',422,'Previous review must share declared financial profile and bank policy identity');
  for(const d of [...pp.documents,...pp.sourceProofs])p.sourceProofs.push(await financeProof(c,ctx,d,clean));
 }
 p.bookRows=await reviewBookRows(c,p.bankAccountCode,p.profile.id,p.endsOn,undefined,sp.bookLedgerMode??'legacy');
 p.laterReversalsEvaluated=false;
 if(stableJSON(bankFinancialFacts(p.bookRows,p.endsOn))!==stableJSON(bankFinancialFacts(sp.bookRows,p.endsOn)))fail('BANK_REVIEW_SOURCE_CHANGED',409,'Through-cutoff book activity changed; refresh and independently accept the underlying reconciliation first');
 for(const m of source.snapshot.data.matches){const row=p.bookRows.find((r:V)=>r.ledger===m.ledger&&r.journalId===m.journalId);if(!row?.eligible)fail('BANK_REVIEW_SOURCE_CHANGED',409,'A Phase 6D proposed match now has a reversed or pending source');}
 p.calculation=bankReviewCalculation(sp,p.previous?.snapshot.packet.calculation??null,p.bookRows,data);
 await peerChecks(c,data,p,recordId);
 p.basisSha256=proposalHash(p);return p;
}

export function assertBankReviewReview(_kind:string,data:V,p:V){
 if(!p.documents.length||[...p.documents,...p.sourceProofs].some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision))fail('BANK_REVIEW_PROOF',422,'Current clean private review and source evidence required');
 if(p.calculation.invalidBookKeys.length)fail('BANK_REVIEW_INVALID_ITEMS',422,'Resolve pending sources or explicitly pair exact reversals before review');
 if(p.calculation.unclassifiedKeys.length)fail('BANK_REVIEW_DISPOSITIONS',422,'Every outstanding item needs a classification, reason and follow-up date');
 if(p.calculation.unresolvedCount>0&&!data.acknowledgeExceptions)fail('BANK_REVIEW_EXCEPTIONS',422,'Acknowledge the remaining outstanding items, declarations and unexplained differences');
}
