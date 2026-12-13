import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {mapRow} from '../records/repository.js';
import {financeProof,financeRetained} from '../finance/packet.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {bankPreparationRetained,bankPreparationPacket,bankCSVBytes,integratedBankLedgerMode} from '../bank-preparation/packet.js';
import {parseBankCSV} from '../bank-preparation/calculation.js';
import {bankReviewRetained,bankReviewSource,reviewBookRows,bankFinancialFacts,assertBankReviewReview} from '../bank-reviews/packet.js';
import {bankReviewCalculation} from '../bank-reviews/calculation.js';
import {validateBankTreatments,bankAdjustmentCalculation} from './calculation.js';

export const engine='bank-adjustment-v1';
const bad=(message:string):never=>fail('BANK_ADJUSTMENT_INTEGRITY',503,message);
const changed=(message:string):never=>fail('BANK_ADJUSTMENT_SOURCE_CHANGED',409,message);
export async function bankAdjustmentRetained(c:PoolClient,r:V){
 const latest=(await c.query('SELECT * FROM roof_ops.bank_adjustment_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];
 if(!latest||proposalHash(r)!==latest.snapshot_sha256||stableJSON(r)!==stableJSON(latest.snapshot))bad('Bank adjustment root differs from immutable history');
 let effective=null;
 if(r.effectiveRevision){const e=(await c.query('SELECT * FROM roof_ops.bank_adjustment_version WHERE record_id=$1 AND number=$2',[r.id,r.effectiveRevision])).rows[0];if(!e||e.action!=='accept'||e.snapshot.state!=='accepted'||e.snapshot.effectiveRevision!==e.number||proposalHash(e.snapshot)!==e.snapshot_sha256)bad('Independent bank adjustment acceptance missing');effective={id:r.id,versionId:e.id,sha256:e.snapshot_sha256,snapshot:e.snapshot};}
 return {id:r.id,root:r,effective};
}
async function selected(c:PoolClient,table:string,id:string,versionId:string,kind:string){
 const raw=(await c.query(`SELECT * FROM roof_ops.${table}_record WHERE id=$1 FOR SHARE`,[id])).rows[0];
 if(!raw||raw.kind!==kind)fail('BANK_ADJUSTMENT_SOURCE',422,'Select the required independently accepted '+kind);
 const r=table==='finance'?await financeRetained(c,mapRow(raw)):table==='bank_preparation'?await bankPreparationRetained(c,mapRow(raw)):table==='bank_review'?await bankReviewRetained(c,mapRow(raw)):await bankAdjustmentRetained(c,mapRow(raw));
 if(r.root.state!=='accepted'||r.effective?.versionId!==versionId)changed('Exact current accepted sources without pending corrections are required');
 return r.effective!;
}
async function retainedClaims(c:PoolClient,table:string){
 const out:V[]=[];
 for(const raw of (await c.query(`SELECT * FROM roof_ops.${table}_record WHERE state<>'voided' ORDER BY id`)).rows){
  const r=mapRow(raw) as V,retained=table==='bank_preparation'?await bankPreparationRetained(c,r):table==='bank_review'?await bankReviewRetained(c,r):await bankAdjustmentRetained(c,r);
  const history=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 ORDER BY number`,[r.id])).rows;
  if(history.length!==r.revision||history.some((v,i)=>v.number!==i+1||v.record_id!==r.id||v.snapshot?.id!==r.id||v.snapshot?.revision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256))bad('Reservation history is incomplete or altered');
  out.push(r,...(retained.effective?[retained.effective.snapshot]:[]));
 }
 return out;
}

/** Review lineage stays historically pinned; current adjustment policy is independently selected. */
async function reviewLineage(c:PoolClient,ctx:RequestContext,review:V,clean:boolean,proofs:V[]){
 if((await c.query("SELECT id FROM roof_ops.bank_review_record WHERE state<>'voided' AND data->>'previousReviewId'=$1 LIMIT 1",[review.id])).rowCount)changed('Only the current accepted leaf review may supply an adjustment');
 const imports=new Map<string,V>(),chain:V[]=[],seen=new Set<string>();let at:V|null=review;
 while(at){
  if(seen.has(at.id)||seen.size>=120)bad('Review lineage is cyclic or unbounded');seen.add(at.id);chain.push(at);
  const q:V=at.snapshot.packet,source=await bankReviewSource(c,ctx,q.source.id,q.source.versionId,clean,false);
  if(stableJSON(source)!==stableJSON(q.source))bad('Review reconciliation source pin differs from retained history');
  const imported=source.snapshot.packet.import;
  const bytes=await bankCSVBytes(c,imported.snapshot.data.sourceDocument),parsed=parseBankCSV(bytes.bytes,imported.snapshot.data.startsOn,imported.snapshot.data.endsOn);
  for(const key of ['format','sourceSha256','byteLength','lines','movementCents','duplicateLikeCount'])if(stableJSON(parsed[key as keyof typeof parsed])!==stableJSON(imported.snapshot.packet[key]))bad('Retained statement import differs from its actual private CSV');
  imports.set(imported.versionId,imported);
  const books=await reviewBookRows(c,q.bankAccountCode,q.profile.id,q.endsOn,undefined,integratedBankLedgerMode);
  if(stableJSON(bankFinancialFacts(books,q.endsOn))!==stableJSON(bankFinancialFacts(source.snapshot.packet.bookRows,q.endsOn)))changed('Through-cutoff financial activity changed; correct the source review first');
  const matches=[...source.snapshot.data.matches.map((m:V)=>({ledger:m.ledger,journalId:m.journalId})),...at.snapshot.data.matches.map((m:V)=>{const [,ledger,journalId]=m.bookKey.split(':');return {ledger,journalId};})];
  if(matches.some((m:V)=>!books.find(r=>r.ledger===m.ledger&&r.journalId===m.journalId)?.eligible))changed('An earlier matched book source has a pending correction or reversal');
  const calculation=bankReviewCalculation(source.snapshot.packet,q.previous?.snapshot.packet.calculation??null,books,at.snapshot.data);
  if(stableJSON(calculation)!==stableJSON(q.calculation))changed('Review eligibility or outstanding calculation changed; explicitly correct and review first');
  for(const d of [...q.documents,...q.sourceProofs,...source.snapshot.packet.documents,...source.snapshot.packet.sourceProofs,...imported.snapshot.packet.documents,...imported.snapshot.packet.sourceProofs])proofs.push(await financeProof(c,ctx,d,clean));
  const proofPacket={...q,documents:await Promise.all(q.documents.map((d:V)=>financeProof(c,ctx,d,clean))),sourceProofs:[],calculation};
  assertBankReviewReview('review',at.snapshot.data,proofPacket);
  const previous:V|null=q.previous?await selected(c,'bank_review',q.previous.id,q.previous.versionId,'review'):null;
  if(previous&&stableJSON(previous)!==stableJSON(q.previous))bad('Review predecessor pin differs from immutable source');
  at=previous;
 }
 return {imports,chain};
}

export async function bankAdjustmentPacket(c:PoolClient,ctx:RequestContext,kind:string,data:V,clean=false,recordId:string|null=null):Promise<V>{
 const documents=[];for(const d of data.documents)documents.push(await financeProof(c,ctx,d,clean));
 const p:V={engine,kind,entityId:ctx.entityId,currency:'USD',purpose:'synthetic_bank_adjustment',bookAuthority:'quickbooks',externalRelease:false,productionPosting:false,bankConnected:false,bankClearanceVerified:false,externallyReconciled:false,documents,sourceProofs:[]};
 if(kind==='policy'){
  for(const k of ['profile','chart','period']){p[k]=await selected(c,'finance',data[k+'Id'],data[k+'VersionId'],k);for(const d of p[k].snapshot.data.documents)p.sourceProofs.push(await financeProof(c,ctx,d,clean));}
  p.bankPolicy=await selected(c,'bank_preparation',data.bankPolicyId,data.bankPolicyVersionId,'policy');
  const fresh=await bankPreparationPacket(c,ctx,'policy',p.bankPolicy.snapshot.data,clean,p.bankPolicy.id);
  if(stableJSON(fresh)!==stableJSON(p.bankPolicy.snapshot.packet))changed('Refresh and independently review the changed bank policy');
  p.sourceProofs.push(...fresh.documents,...fresh.sourceProofs);
  const profile=p.profile.snapshot.data,chart=p.chart.snapshot.data,period=p.period.snapshot.data,bp=p.bankPolicy.snapshot.data;
  if(profile.currency!=='USD'||profile.bookAuthority!=='quickbooks'||profile.accountingBasis!=='accrual'||chart.profileId!==p.profile.id||chart.profileVersionId!==p.profile.versionId||period.profileId!==p.profile.id||period.profileVersionId!==p.profile.versionId||period.requestedState!=='open'||bp.profileId!==p.profile.id||bp.profileVersionId!==p.profile.versionId||bp.chartId!==p.chart.id||bp.chartVersionId!==p.chart.versionId)fail('BANK_ADJUSTMENT_FOUNDATION',422,'Current matching USD QuickBooks accrual profile, chart, open period and bank policy are required');
  validateBankTreatments(data,chart,bp.bankAccountCode);
  Object.assign(p,{bankAccountCode:bp.bankAccountCode,accountLabel:bp.accountLabel,enabled:data.enabled,authority:data.authority,treatments:data.treatments,startsOn:period.startsOn,endsOn:period.endsOn});
 }else{
  p.freshnessBookMode=integratedBankLedgerMode;
  p.policy=await selected(c,'bank_adjustment',data.policyId,data.policyVersionId,'policy');
  const fresh=await bankAdjustmentPacket(c,ctx,'policy',p.policy.snapshot.data,clean,p.policy.id);assertBankAdjustmentReview('policy',p.policy.snapshot.data,fresh);
  if(stableJSON(fresh)!==stableJSON(p.policy.snapshot.packet))changed('Refresh and independently review the changed adjustment policy');
  for(const k of ['profile','chart','period','bankPolicy','bankAccountCode','accountLabel','startsOn','endsOn'])p[k]=fresh[k];p.sourceProofs.push(...fresh.documents,...fresh.sourceProofs);
  p.review=await selected(c,'bank_review',data.reviewId,data.reviewVersionId,'review');
  const lineage=await reviewLineage(c,ctx,p.review,clean,p.sourceProofs),rp=p.review.snapshot.packet;
  if(rp.profile.id!==p.profile.id||rp.chart.id!==p.chart.id||rp.policy.id!==p.bankPolicy.id||rp.bankAccountCode!==p.bankAccountCode||rp.entityId!==ctx.entityId)fail('BANK_ADJUSTMENT_LINEAGE',422,'Review and current policy must share profile, chart, bank policy and bank control identities');
  p.item=rp.calculation.closingOutstanding.find((i:V)=>i.key===data.itemKey&&i.side==='bank');
  p.disposition=rp.calculation.dispositions.find((d:V)=>d.itemKey===data.itemKey);
  if(!p.item||!p.disposition||!['bank_fee','interest','source_correction'].includes(p.disposition.classification))fail('BANK_ADJUSTMENT_ITEM',422,'Select a reviewed bank fee, interest or clearing correction from the current outstanding list');
  p.originImport=lineage.imports.get(p.item.importVersionId);
  if(!p.originImport)bad('Outstanding origin is absent from the retained review lineage');
  const source=p.originImport.snapshot,bytes=await bankCSVBytes(c,source.data.sourceDocument),parsed=parseBankCSV(bytes.bytes,source.data.startsOn,source.data.endsOn),line=parsed.lines.find(l=>l.lineId===p.item.lineId);
  if(!line||['lineId','externalId','postedDate','description','amountCents'].some(k=>line[k as keyof typeof line]!==p.item[k])||p.item.date!==line.postedDate)bad('Outstanding item differs from its original retained CSV observation');
  Object.assign(p,{accountingDate:data.accountingDate,reference:data.reference});
  p.calculation=bankAdjustmentCalculation(data,{...p.policy.snapshot.data,bankAccountCode:p.bankAccountCode},p.item,p.disposition,p.period.snapshot.data,rp.endsOn);p.treatment=p.calculation.treatment;
  for(const r of await retainedClaims(c,'bank_preparation'))if(r.kind==='reconciliation'&&r.data.matches.some((m:V)=>'bank:'+r.packet.import.versionId+':'+m.lineId===data.itemKey))fail('BANK_ADJUSTMENT_RESERVED',409,'The origin is already reserved by a bank preparation match');
  for(const r of await retainedClaims(c,'bank_review'))if(r.data.matches.some((m:V)=>m.bankKey===data.itemKey))fail('BANK_ADJUSTMENT_RESERVED',409,'The origin is already reserved by a bank review match');
 }
 for(const r of await retainedClaims(c,'bank_adjustment'))if(r.id!==recordId){
  if(kind==='policy'&&r.kind==='policy'&&r.data.bankPolicyId===data.bankPolicyId&&r.data.periodId===data.periodId)fail('BANK_ADJUSTMENT_DUPLICATE',409,'Revise the retained adjustment policy for this bank policy and period');
  if(kind==='adjustment'&&r.kind==='adjustment'&&(r.data.itemKey===data.itemKey||r.packet.bankAccountCode===p.bankAccountCode&&r.data.reference===data.reference))fail('BANK_ADJUSTMENT_RESERVED',409,'An origin or bank-control reference is already reserved by another retained proposal');
 }
 const unique=new Map<string,V>();for(const d of p.sourceProofs){const old=unique.get(d.versionId);if(old&&stableJSON(old)!==stableJSON(d))bad('One source evidence version has inconsistent retained identities');unique.set(d.versionId,d);}p.sourceProofs=[...unique.values()].sort((a,b)=>a.versionId.localeCompare(b.versionId));
 p.basisSha256=proposalHash(p);return p;
}

export function assertBankAdjustmentReview(kind:string,data:V,p:V){
 if(!p.documents.length||[...p.documents,...p.sourceProofs].some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision))fail('BANK_ADJUSTMENT_PROOF',422,'Current clean private proposal, policy and source evidence is required');
 if(kind==='policy'&&(!data.enabled||!data.authority.trim()||!data.treatments.length||data.treatments.some((t:V)=>!t.declaration.trim())))fail('BANK_ADJUSTMENT_POLICY',422,'Enable the policy and declare accounting authority and every permitted treatment before review');
 if(kind==='adjustment'&&!data.acknowledgeProposedOnly)fail('BANK_ADJUSTMENT_ACKNOWLEDGMENT',422,'Acknowledge this is an unposted proposal requiring manual accounting review');
}
