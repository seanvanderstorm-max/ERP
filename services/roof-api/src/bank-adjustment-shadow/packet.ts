import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {exact,estimateText as text} from '../estimates/calculation.js';
import {uuid} from '../production/calculation.js';
import {bankDay} from '../bank-preparation/calculation.js';
import {integratedBankLedgerMode} from '../bank-preparation/packet.js';
import {financeProof,financeRetained} from '../finance/packet.js';
import {bankPreparationRetained} from '../bank-preparation/packet.js';
import {bankReviewRetained} from '../bank-reviews/packet.js';
import {bankAdjustmentRetained,bankAdjustmentPacket,assertBankAdjustmentReview} from '../bank-adjustments/packet.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {mapRow} from '../records/repository.js';
import {balanced} from '../shadow/packet.js';
import {fail} from '../purchasing/issuance-contract.js';
export {balanced};
export const kinds=['policy','entry','reversal','replacement'];
const bad=(why:string):never=>fail('BANK_ADJUSTMENT_SHADOW_INTEGRITY',503,why);
export function normalizeBankAdjustmentShadow(kind:string,d:V){
 if(!kinds.includes(kind))fail('INVALID_BANK_ADJUSTMENT_SHADOW',400,'Supported shadow kind required');
 exact(d,kind==='policy'?['title','documents','profileId','profileVersionId','chartId','chartVersionId','periodId','periodVersionId','purpose','enabled','authority']:['title','documents','policyId','policyVersionId','adjustmentId','adjustmentVersionId','targetJournalId','accountingDate']);
 if(!Array.isArray(d.documents)||!d.documents.length||d.documents.length>30)fail('INVALID_BANK_ADJUSTMENT_SHADOW',400,'Private evidence required');
 const documents=d.documents.map((p:V)=>{exact(p,['jobId','documentId','versionId']);return {jobId:uuid(p.jobId),documentId:uuid(p.documentId),versionId:uuid(p.versionId)};});
 if(new Set(documents.map((p:V)=>p.versionId)).size!==documents.length)fail('INVALID_BANK_ADJUSTMENT_SHADOW',400,'Distinct evidence required');
 const base={title:text(d.title,200,true),documents};
 if(kind==='policy'){if(d.purpose!=='synthetic_bank_adjustment_shadow'||typeof d.enabled!=='boolean')fail('INVALID_BANK_ADJUSTMENT_SHADOW',400,'Explicit synthetic posting authority required');return {...base,...Object.fromEntries(['profile','chart','period'].flatMap(k=>[[k+'Id',uuid(d[k+'Id'])],[k+'VersionId',uuid(d[k+'VersionId'])]])),purpose:d.purpose,enabled:d.enabled,authority:text(d.authority,4000,true)};}
 if(kind==='reversal'?(d.adjustmentId!==null||d.adjustmentVersionId!==null||!d.targetJournalId):!d.adjustmentId||!d.adjustmentVersionId||(kind==='entry'?d.targetJournalId!==null:!d.targetJournalId))fail('INVALID_BANK_ADJUSTMENT_SHADOW',400,'Select exact adjustment or linked journal target');
 return {...base,policyId:uuid(d.policyId),policyVersionId:uuid(d.policyVersionId),adjustmentId:d.adjustmentId===null?null:uuid(d.adjustmentId),adjustmentVersionId:d.adjustmentVersionId===null?null:uuid(d.adjustmentVersionId),targetJournalId:d.targetJournalId===null?null:uuid(d.targetJournalId),accountingDate:bankDay(d.accountingDate)};
}
export async function bankAdjustmentShadowRetained(c:PoolClient,r:V){const v=(await c.query('SELECT * FROM roof_ops.bank_adjustment_shadow_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];if(!v||v.snapshot_sha256!==proposalHash(r)||stableJSON(v.snapshot)!==stableJSON(r))bad('Shadow root differs from immutable history');let effective=null;if(r.effectiveRevision){const e=(await c.query('SELECT * FROM roof_ops.bank_adjustment_shadow_version WHERE record_id=$1 AND number=$2',[r.id,r.effectiveRevision])).rows[0];if(!e||e.action!=='accept'||e.snapshot.state!=='accepted'||proposalHash(e.snapshot)!==e.snapshot_sha256)bad('Independent acceptance missing');effective={id:r.id,versionId:e.id,sha256:e.snapshot_sha256,snapshot:e.snapshot};}return {id:r.id,root:r,effective};}
async function selected(c:PoolClient,table:string,id:string,versionId:string,kind:string){const raw=(await c.query(`SELECT * FROM roof_ops.${table}_record WHERE id=$1 FOR SHARE`,[id])).rows[0];if(!raw||raw.kind!==kind)fail('BANK_ADJUSTMENT_SHADOW_SOURCE',422,'Required accepted source missing');const r=table==='finance'?await financeRetained(c,mapRow(raw)):table==='bank_adjustment'?await bankAdjustmentRetained(c,mapRow(raw)):await bankAdjustmentShadowRetained(c,mapRow(raw));if(r.root.state!=='accepted'||r.effective?.versionId!==versionId)fail('BANK_ADJUSTMENT_SHADOW_SOURCE_CHANGED',409,'Exact current independently accepted source required');return r.effective!;}
/** Current proposals and retained acceptances both reserve consumed book identities. */
async function assertTargetUnreserved(c:PoolClient,targetId:string){
 const key='book:adjustment:'+targetId;
 for(const [table,retain] of [['bank_preparation',bankPreparationRetained],['bank_review',bankReviewRetained]] as const){
  const raw=(await c.query(`SELECT * FROM roof_ops.${table}_record WHERE state<>'voided' ORDER BY id`)).rows;
  for(const row of raw){const r=mapRow(row) as V,retained=await retain(c,r),history=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 ORDER BY number`,[r.id])).rows;
   if(history.length!==r.revision||history.some((v,i)=>v.number!==i+1||v.record_id!==r.id||v.snapshot?.id!==r.id||v.snapshot?.revision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256))bad('Bank comparison reservation history altered');
   for(const claim of [r,...(retained.effective?[retained.effective.snapshot]:[])]){
    if(table==='bank_preparation'&&claim.kind==='reconciliation'&&claim.data.matches.some((m:V)=>m.ledger==='adjustment'&&m.journalId===targetId))fail('BANK_ADJUSTMENT_SHADOW_DEPENDENCY',409,'Correct and independently review the retained bank reconciliation match before reversing this journal');
    if(table==='bank_review'&&(claim.data.matches.some((m:V)=>m.bookKey===key)||claim.data.reversalPairs.some((m:V)=>m.bookKey===key||m.reversalKey===key)||claim.data.openingBookItems.some((m:V)=>m.ledger==='adjustment'&&m.journalId===targetId)))fail('BANK_ADJUSTMENT_SHADOW_DEPENDENCY',409,'Correct and independently review the retained bank review reservation before reversing this journal');
   }
  }
 }
}
export async function bankAdjustmentShadowJournals(c:PoolClient){
 const rows=(await c.query('SELECT * FROM roof_ops.bank_adjustment_shadow_journal ORDER BY created_at,id')).rows,prior=new Map<string,V>();
 for(const j of rows){
  if(proposalHash(j.payload)!==j.sha256)bad('Journal hash mismatch');balanced(j.payload.rows);
  const versions=(await c.query("SELECT * FROM roof_ops.bank_adjustment_shadow_version WHERE record_id=$1 AND action='post'",[j.request_id])).rows;
  if(versions.length!==1)bad('Journal must have exactly one immutable posting action');const v=versions[0],s=v.snapshot;
  if(s?.state!=='posted'||s.kind!==j.kind||s.id!==j.request_id||proposalHash(s)!==v.snapshot_sha256||s.data.targetJournalId!==j.target_id||s.packet.source?.id!==j.source_id||s.packet.source?.versionId!==j.source_version_id)bad('Journal post history mismatch');
  const expected={...s.packet,requestId:j.request_id,acceptedRevision:s.effectiveRevision,preparedBy:s.preparedBy,reviewedBy:s.reviewedBy,postedBy:v.actor,postingReason:v.reason};
  if(stableJSON(expected)!==stableJSON(j.payload))bad('Journal payload differs from reviewed post');
  const source=(await c.query('SELECT * FROM roof_ops.bank_adjustment_version WHERE id=$1',[j.source_version_id])).rows[0];
  if(!source||source.record_id!==j.source_id||source.action!=='accept'||source.snapshot?.state!=='accepted'||proposalHash(source.snapshot)!==source.snapshot_sha256||source.snapshot_sha256!==j.payload.source.sha256||stableJSON(source.snapshot)!==stableJSON(j.payload.source.snapshot))bad('Journal source acceptance mismatch');
  const chronology=(await c.query('SELECT source.created_at<=journal.created_at AS source_before_journal,post.created_at>=journal.created_at AS post_after_journal FROM roof_ops.bank_adjustment_shadow_journal journal JOIN roof_ops.bank_adjustment_version source ON source.tenant_id=journal.tenant_id AND source.entity_id=journal.entity_id AND source.id=journal.source_version_id JOIN roof_ops.bank_adjustment_shadow_version post ON post.tenant_id=journal.tenant_id AND post.entity_id=journal.entity_id AND post.id=$2 WHERE journal.id=$1',[j.id,v.id])).rows[0];
  if(!chronology?.source_before_journal||!chronology.post_after_journal)bad('Journal source or posting chronology mismatch');
  if(j.kind==='reversal'){const target=prior.get(j.target_id);if(!target||target.kind==='reversal'||target.source_id!==j.source_id||target.source_version_id!==j.source_version_id||j.payload.accountingDate<target.payload.accountingDate||stableJSON(j.payload.rows)!==stableJSON(target.payload.rows.map((l:V)=>({...l,debitCents:l.creditCents,creditCents:l.debitCents}))))bad('Reversal target or rows mismatch');}
  else{if(stableJSON(j.payload.rows)!==stableJSON(source.snapshot.packet.calculation.rows)||j.payload.bankAccountCode!==source.snapshot.packet.bankAccountCode||j.payload.accountingDate<source.snapshot.data.accountingDate)bad('Journal rows differ from source adjustment');if(j.kind==='replacement'){const target=prior.get(j.target_id);if(!target||target.kind==='reversal'||target.source_id!==j.source_id||target.source_version_id===j.source_version_id||j.payload.accountingDate<target.payload.accountingDate||![...prior.values()].some(x=>x.kind==='reversal'&&x.target_id===target.id))bad('Replacement target missing prior reversal');}}
  prior.set(j.id,j);
 }
 return rows as V[];
}
export async function bankAdjustmentShadowPacket(c:PoolClient,ctx:RequestContext,kind:string,data:V,clean=false):Promise<V>{
 const documents=[];for(const d of data.documents)documents.push(await financeProof(c,ctx,d,clean));const p:V={engine:'bank-adjustment-shadow-v1',kind,entityId:ctx.entityId,currency:'USD',purpose:'synthetic_bank_adjustment_shadow',bookAuthority:'quickbooks',productionPosting:false,externalRelease:false,bankClearanceVerified:false,bankReviewIntegrated:false,documents,sourceProofs:[]};
 if(kind==='policy'){
  for(const k of ['profile','chart','period']){p[k]=await selected(c,'finance',data[k+'Id'],data[k+'VersionId'],k);for(const d of p[k].snapshot.data.documents)p.sourceProofs.push(await financeProof(c,ctx,d,clean));}
  const profile=p.profile.snapshot.data,chart=p.chart.snapshot.data,period=p.period.snapshot.data;if(profile.currency!=='USD'||profile.bookAuthority!=='quickbooks'||profile.accountingBasis!=='accrual'||chart.profileId!==p.profile.id||chart.profileVersionId!==p.profile.versionId||period.profileId!==p.profile.id||period.profileVersionId!==p.profile.versionId||period.requestedState!=='open')fail('BANK_ADJUSTMENT_SHADOW_FOUNDATION',422,'Current accrual profile, chart and open period required');Object.assign(p,{enabled:data.enabled,authority:data.authority,startsOn:period.startsOn,endsOn:period.endsOn});
 }else{
  p.freshnessBookMode=integratedBankLedgerMode;p.bankReviewIntegrated=true;
  p.policy=await selected(c,'bank_adjustment_shadow',data.policyId,data.policyVersionId,'policy');const policy=p.policy.snapshot,fresh=await bankAdjustmentShadowPacket(c,ctx,'policy',policy.data,clean);assertBankAdjustmentShadowReview('policy',policy.data,fresh);if(stableJSON(fresh)!==stableJSON(policy.packet))fail('BANK_ADJUSTMENT_SHADOW_SOURCE_CHANGED',409,'Posting policy changed');
  for(const k of ['profile','chart','period','startsOn','endsOn'])p[k]=fresh[k];p.sourceProofs.push(...fresh.documents,...fresh.sourceProofs);p.accountingDate=data.accountingDate;
  if(data.accountingDate<p.startsOn||data.accountingDate>p.endsOn||data.accountingDate>new Date().toISOString().slice(0,10))fail('BANK_ADJUSTMENT_SHADOW_PERIOD',422,'Use a nonfuture date in the current open period');
  const rows=await bankAdjustmentShadowJournals(c);let target:V|null=null;
  if(data.targetJournalId){target=rows.find(j=>j.id===data.targetJournalId)??null;if(!target||target.kind==='reversal'||target!.payload.profile.id!==p.profile.id||target!.payload.chart.id!==p.chart.id)fail('BANK_ADJUSTMENT_SHADOW_TARGET',422,'Same profile/chart original journal required');const reversed=rows.some(j=>j.kind==='reversal'&&j.target_id===target!.id);if(kind==='reversal'&&reversed||kind==='replacement'&&(!reversed||rows.some(j=>j.kind==='replacement'&&j.target_id===target!.id)))fail('BANK_ADJUSTMENT_SHADOW_TARGET',409,'Reverse once before a single linked replacement');if(data.accountingDate<target!.payload.accountingDate)fail('BANK_ADJUSTMENT_SHADOW_DATE',422,'Correction cannot predate target');p.target={id:target!.id,sha256:target!.sha256,packet:target!.payload};}
  if(kind==='reversal'){await assertTargetUnreserved(c,target!.id);p.source=target!.payload.source;p.bankAccountCode=target!.payload.bankAccountCode;p.rows=target!.payload.rows.map((l:V)=>({...l,debitCents:l.creditCents,creditCents:l.debitCents}));for(const d of [...target!.payload.documents,...target!.payload.sourceProofs])p.sourceProofs.push(await financeProof(c,ctx,d,clean));}
  else{p.source=await selected(c,'bank_adjustment',data.adjustmentId,data.adjustmentVersionId,'adjustment');const s=p.source.snapshot,sp=await bankAdjustmentPacket(c,ctx,'adjustment',s.data,clean,s.id);assertBankAdjustmentReview('adjustment',s.data,sp);if(stableJSON(sp)!==stableJSON(s.packet))fail('BANK_ADJUSTMENT_SHADOW_SOURCE_CHANGED',409,'Refresh and independently review current proposed adjustment');if(sp.profile.id!==p.profile.id||sp.profile.versionId!==p.profile.versionId||sp.chart.id!==p.chart.id||sp.chart.versionId!==p.chart.versionId||sp.period.id!==p.period.id||sp.period.versionId!==p.period.versionId)fail('BANK_ADJUSTMENT_SHADOW_SOURCE',422,'Adjustment and posting policy foundation must match');if(data.accountingDate<s.data.accountingDate)fail('BANK_ADJUSTMENT_SHADOW_DATE',422,'Posting cannot predate proposed adjustment');if(kind==='entry'&&rows.some(j=>j.source_id===p.source.id)||rows.some(j=>j.source_id===p.source.id&&j.source_version_id===p.source.versionId&&j.kind!=='reversal'))fail('BANK_ADJUSTMENT_SHADOW_ALREADY_POSTED',409,'Use a linked reversal and newer accepted replacement');if(kind==='replacement'&&(target!.source_id!==p.source.id||target!.source_version_id===p.source.versionId))fail('BANK_ADJUSTMENT_SHADOW_TARGET',422,'Replacement requires a newer accepted version of the same source');p.bankAccountCode=sp.bankAccountCode;p.rows=sp.calculation.rows;p.sourceProofs.push(...sp.documents,...sp.sourceProofs);}
  Object.assign(p,balanced(p.rows));
 }
 p.basisSha256=proposalHash(p);return p;
}
export function assertBankAdjustmentShadowReview(kind:string,data:V,p:V){if(!p.documents.length||[...p.documents,...p.sourceProofs].some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision))fail('BANK_ADJUSTMENT_SHADOW_PROOF',422,'Current clean authority and source evidence required');if(kind==='policy'&&(!data.enabled||!data.authority.trim()))fail('BANK_ADJUSTMENT_SHADOW_POLICY',422,'Explicit enabled synthetic posting authority required');}
