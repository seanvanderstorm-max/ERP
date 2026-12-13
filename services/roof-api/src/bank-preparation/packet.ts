import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {mapRow} from '../records/repository.js';
import {financeProof,financeRetained} from '../finance/packet.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {cashShadowJournals,cashShadowLines} from '../cash-shadow/packet.js';
import {paymentStatementJournals} from '../vendor-statements/packet.js';
import {bankAdjustmentShadowJournals} from '../bank-adjustment-shadow/packet.js';
import {parseBankCSV,bankComparison} from './calculation.js';

export const engine='bank-preparation-v1';
export const integratedBankLedgerMode='cash-payment-adjustment-v1';
const bad=(message:string):never=>fail('BANK_PREPARATION_INTEGRITY',503,message);
const pin=(r:V)=>({...r.effective});

/**
 * Retain only the identities needed to enforce the original private branches.
 * The journal id/hash alongside this value binds it to the immutable journal;
 * embedding the journal payload here would recursively duplicate every earlier
 * review and journal when the next period is prepared.
 */
export function compactJournalEvidence(payload:V):V{
 const pending:unknown[]=[{packet:payload}],seen=new Set<object>(),proofs=new Map<string,V>();let nodes=0;
 while(pending.length){
  const value=pending.pop();if(value===null||typeof value!=='object'||seen.has(value))continue;
  seen.add(value);if(++nodes>1000000)bad('Journal evidence graph exceeds its bounded traversal');
  const object=value as V;
  if(Object.hasOwn(object,'packet')){
   const packet=object.packet;if(!packet||!Array.isArray(packet.documents)||!Array.isArray(packet.sourceProofs))bad('Journal private evidence is malformed');
   for(const d of [...packet.documents,...packet.sourceProofs]){
    if(!d||['jobId','documentId','versionId','branchId'].some(k=>typeof d[k]!=='string'||!d[k]))bad('Journal private evidence identity is malformed');
    if(!Number.isSafeInteger(d.documentRevision)||!Number.isSafeInteger(d.number)||d.number<1||d.documentRevision<d.number||typeof d.filename!=='string'||!d.filename||typeof d.mediaType!=='string'||!d.mediaType||!Number.isSafeInteger(d.byteLength)||d.byteLength<1||d.byteLength>5242880||typeof d.sha256!=='string'||!/^[a-f0-9]{64}$/.test(d.sha256)||!['clean','quarantined','rejected'].includes(d.scanState)||!Object.hasOwn(d,'scanEngine')||d.scanEngine!==null&&typeof d.scanEngine!=='string')bad('Journal private evidence metadata is malformed');
    // Keep only immutable evidence metadata (and its captured branch), so the
    // existing recovery validator can still check bytes and scanner verdicts.
    // Distinct historical metadata variants are retained rather than hidden.
    const fields=['jobId','documentId','versionId','branchId','documentRevision','number','filename','mediaType','byteLength','sha256','scanState','scanEngine'];
    const proof=Object.fromEntries(fields.filter(k=>Object.hasOwn(d,k)).map(k=>[k,d[k]]));
    const key=JSON.stringify([proof.jobId,proof.documentId,proof.versionId,proof.branchId,stableJSON(proof)]);
    proofs.set(key,proof);if(proofs.size>10000)bad('Journal private evidence exceeds its bounded identity list');
   }
  }
  for(const child of Object.values(object))if(child!==null&&typeof child==='object')pending.push(child);
 }
 return {packet:{documents:[...proofs.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,v])=>v),sourceProofs:[]}};
}

export async function bankPreparationRetained(c:PoolClient,r:V){
 const v=(await c.query('SELECT * FROM roof_ops.bank_preparation_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];
 if(!v||v.snapshot_sha256!==proposalHash(r)||stableJSON(v.snapshot)!==stableJSON(r))bad('Bank preparation differs from immutable history');
 let effective=null;
 if(r.effectiveRevision){const e=(await c.query('SELECT * FROM roof_ops.bank_preparation_version WHERE record_id=$1 AND number=$2',[r.id,r.effectiveRevision])).rows[0];if(!e||e.action!=='accept'||e.snapshot.state!=='accepted'||e.snapshot.effectiveRevision!==e.number||proposalHash(e.snapshot)!==e.snapshot_sha256)bad('Independent bank preparation acceptance missing');effective={id:r.id,versionId:e.id,sha256:e.snapshot_sha256,snapshot:e.snapshot};}
 return {id:r.id,root:r,effective};
}

async function selected(c:PoolClient,id:string,versionId:string,kind:string){
 const raw=(await c.query('SELECT * FROM roof_ops.bank_preparation_record WHERE id=$1 FOR SHARE',[id])).rows[0];
 if(!raw||raw.kind!==kind)fail('BANK_PREPARATION_SOURCE',422,'Select the required bank preparation source');
 const r=await bankPreparationRetained(c,mapRow(raw));
 if(r.root.state!=='accepted'||r.effective?.versionId!==versionId)fail('BANK_PREPARATION_SOURCE',409,'Exact current independently accepted source without pending correction required');
 return r;
}

/** Historical bytes, not client-supplied line objects, are the import source. */
export async function bankCSVBytes(c:PoolClient,ref:V){
 const row=(await c.query('SELECT v.*,d.job_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.document_content b ON b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id AND b.id=v.object_id WHERE v.id=$1 AND d.id=$2',[ref.versionId,ref.documentId])).rows[0];
 if(!row||row.job_id!==ref.jobId||row.media_type!=='text/csv'||!/\.csv$/i.test(row.filename))fail('BANK_PREPARATION_SOURCE',422,'Select an exact private text/csv document version');
 if(row.byte_length!==row.bytes.length||createHash('sha256').update(row.bytes).digest('hex')!==row.sha256)bad('Private CSV bytes differ from their retained version');
 return row;
}

/** Verify immutable source/line derivation before reading cash bank legs. */
async function cashBankJournals(c:PoolClient){
 const {rows}=await cashShadowJournals(c),byId=new Map(rows.map(j=>[j.id,j]));
 for(const j of rows){
  const p=j.payload,v=(await c.query('SELECT * FROM roof_ops.cash_version WHERE id=$1',[j.source_version_id])).rows[0];
  if(!v||v.action!=='accept'||v.record_id!==j.source_id||v.snapshot?.state!=='accepted'||v.snapshot?.effectiveRevision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256||p.source?.id!==j.source_id||p.source?.versionId!==j.source_version_id||p.source?.sha256!==v.snapshot_sha256||v.snapshot.kind!==p.sourceKind||v.snapshot.data.customerId!==p.customer?.id||new Date(v.created_at)>new Date(j.created_at))bad('Cash bank journal source or chronology mismatch');
  let expected;
  if(j.kind==='reversal'){const target=byId.get(j.target_id);if(!target||target.kind==='reversal'||target.source_id!==j.source_id||target.source_version_id!==j.source_version_id||stableJSON(target.payload.source)!==stableJSON(p.source)||new Date(target.created_at)>new Date(j.created_at)||p.accountingDate<target.payload.accountingDate)bad('Cash bank reversal target mismatch');expected=target!.payload.rows.map((l:V)=>({...l,debitCents:l.creditCents,creditCents:l.debitCents}));}
  else expected=cashShadowLines(v.snapshot,p.policyData);
  if(stableJSON(expected)!==stableJSON(p.rows))bad('Cash bank journal lines differ from immutable source');
 }
 return rows as V[];
}

/** Pinned book rows can be reconstructed with historical source status for recovery. */
export async function bankBookRows(c:PoolClient,bankAccountCode:string,profileId:string,cutoff:string,pinned?:V[],asOf?:string,mode='legacy'){
 const cash=await cashBankJournals(c),payments=(await paymentStatementJournals(c)).rows as V[],out:V[]=[];
 if(mode!=='legacy'&&mode!==integratedBankLedgerMode)bad('Unknown bank journal integration mode');
 const ledgers:Array<[string,V[],string,string]>=[['cash',cash,'cash','cash'],['payment',payments,'disbursement','disbursement']];
 if(mode===integratedBankLedgerMode)ledgers.push(['adjustment',await bankAdjustmentShadowJournals(c),'bank_adjustment','bank_adjustment']);
 for(const [ledger,allRows,table,journalTable] of ledgers){
  const priorIds=asOf?new Set((await c.query(`SELECT id FROM roof_ops.${journalTable}_shadow_journal WHERE created_at<=$1`,[asOf])).rows.map(r=>r.id)):null;
  const rows=priorIds?allRows.filter(j=>priorIds.has(j.id)):allRows;
  const byId=new Map(rows.map(j=>[j.id,j])),selectedPins=pinned?.filter(x=>x.ledger===ledger),journalRows=pinned?selectedPins!.map(p=>{const j=byId.get(p.journalId);if(!j||j.sha256!==p.sha256)bad('Pinned bank journal missing, altered or later than preparation');return j!;}):rows;
  if(pinned){const expected=rows.filter(j=>j.payload.profile?.id===profileId&&j.payload.rows.some((l:V)=>l.component==='bank'&&l.accountCode===bankAccountCode));if(expected.length!==journalRows.length)bad('Historical bank journal set is incomplete');}
  for(const j of journalRows){
   const p=j.payload,legs=(p.rows as V[]).filter(l=>l.component==='bank'&&l.accountCode===bankAccountCode);
   if(!legs.length||p.profile?.id!==profileId){if(pinned)bad('Pinned journal has no bank leg on this profile/control');continue;}
   if(legs.length!==1)bad('Bank journal must have one declared bank leg');
   const source=(await c.query(`SELECT v.*,r.state current_state,e.id current_version_id FROM roof_ops.${table}_version v JOIN roof_ops.${table}_record r ON r.tenant_id=v.tenant_id AND r.entity_id=v.entity_id AND r.id=v.record_id LEFT JOIN roof_ops.${table}_version e ON e.tenant_id=r.tenant_id AND e.entity_id=r.entity_id AND e.record_id=r.id AND e.number=r.effective_revision WHERE v.id=$1`,[j.source_version_id])).rows[0];
   if(!source)bad('Bank journal source missing');
   const reversals=rows.filter(r=>r.kind==='reversal'&&r.target_id===j.id),reversedAtCutoff=reversals.some(r=>r.payload.accountingDate<=cutoff),reversedAfterCutoff=reversals.some(r=>r.payload.accountingDate>cutoff);
   let sourceStatus=source.current_state!=='accepted'?'pending_correction':source.current_version_id!==j.source_version_id?'current_version_unposted':'current';
   if(asOf){const historical=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND created_at<=$2 ORDER BY number DESC LIMIT 1`,[j.source_id,asOf])).rows[0];if(!historical||proposalHash(historical.snapshot)!==historical.snapshot_sha256)bad('Historical bank source status missing or altered');const accepted=(await c.query(`SELECT id FROM roof_ops.${table}_version WHERE record_id=$1 AND number=$2`,[j.source_id,historical.snapshot.effectiveRevision])).rows[0];sourceStatus=historical.snapshot.state!=='accepted'?'pending_correction':accepted?.id!==j.source_version_id?'current_version_unposted':'current';}
   const at=reversedAtCutoff,later=reversedAfterCutoff;
   out.push({ledger,journalId:j.id,sha256:j.sha256,kind:j.kind,targetJournalId:j.target_id??null,sourceId:j.source_id,sourceVersionId:j.source_version_id,accountingDate:p.accountingDate,amountCents:(BigInt(legs[0]!.debitCents)-BigInt(legs[0]!.creditCents)).toString(),reference:source.snapshot.data.externalReference??source.snapshot.data.reference??null,eligible:j.kind!=='reversal'&&!at&&sourceStatus==='current',reversedAtCutoff:at,reversedAfterCutoff:later,sourceStatus,...(ledger==='adjustment'?{journalEvidence:compactJournalEvidence(p)}:{})});
  }
 }
 return out.sort((a,b)=>a.accountingDate.localeCompare(b.accountingDate)||a.ledger.localeCompare(b.ledger)||a.journalId.localeCompare(b.journalId));
}

async function duplicateChecks(c:PoolClient,kind:string,data:V,p:V,recordId:string|null){
 const roots=(await c.query("SELECT * FROM roof_ops.bank_preparation_record WHERE state<>'voided' AND($1::uuid IS NULL OR id<>$1) ORDER BY id",[recordId])).rows.map(mapRow) as V[];
 for(const r of roots)await bankPreparationRetained(c,r);
 async function history(r:V){
  const versions=(await c.query('SELECT record_id,number,snapshot,snapshot_sha256 FROM roof_ops.bank_preparation_version WHERE record_id=$1 ORDER BY number',[r.id])).rows;
  if(versions.length!==r.revision||versions.some((v,i)=>v.record_id!==r.id||v.number!==i+1||v.snapshot?.id!==r.id||v.snapshot?.kind!==r.kind||v.snapshot?.revision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256))bad('Bank duplicate reservation history is incomplete or altered');
  return versions.map(v=>v.snapshot as V);
 }
 if(kind==='policy'&&roots.some(r=>r.kind==='policy'&&r.data.bankAccountCode===data.bankAccountCode))fail('BANK_PREPARATION_DUPLICATE',409,'Revise the retained policy for this bank control instead of creating a second account mapping');
 if(kind==='import'){
  const peers=roots.filter(r=>r.kind==='import'&&r.packet.bankAccountCode===p.bankAccountCode);
  if(peers.some(r=>r.data.startsOn<=data.endsOn&&r.data.endsOn>=data.startsOn))fail('BANK_PREPARATION_OVERLAP',409,'Statement period overlaps another retained import; revise that record');
  for(const peer of peers){for(const s of await history(peer)){if(!Array.isArray(s.packet?.lines))bad('Bank import reservation lines missing');if(s.packet.sourceSha256===p.sourceSha256||(s.packet.lines as V[]).some(l=>p.lines.some((n:V)=>n.externalId===l.externalId)))fail('BANK_PREPARATION_DUPLICATE',409,'This bank control already retains the source file or external transaction ID');}}
 }
 if(kind==='reconciliation'){
  const peers=roots.filter(r=>r.kind==='reconciliation');
  if(peers.some(r=>r.data.importId===data.importId))fail('BANK_PREPARATION_DUPLICATE',409,'Revise the retained reconciliation for this import');
  for(const peer of peers){for(const s of await history(peer)){if(!Array.isArray(s.data?.matches))bad('Bank journal reservation matches missing');if((s.data.matches as V[]).some(m=>data.matches.some((n:V)=>n.ledger===m.ledger&&n.journalId===m.journalId)))fail('BANK_PREPARATION_MATCH_RESERVED',409,'A journal is already reserved by another retained reconciliation');}}
 }
}

export async function bankPreparationPacket(c:PoolClient,ctx:RequestContext,kind:string,data:V,clean=false,recordId:string|null=null):Promise<V>{
 const documents=[];for(const d of data.documents)documents.push(await financeProof(c,ctx,d,clean));
 const p:V={engine,kind,entityId:ctx.entityId,currency:'USD',purpose:'synthetic_bank_preparation',bookAuthority:'quickbooks',externalRelease:false,productionPosting:false,bankConnected:false,bankClearanceVerified:false,externallyReconciled:false,documents,sourceProofs:[]};
 if(kind==='policy'){
  for(const k of ['profile','chart']){const raw=(await c.query('SELECT * FROM roof_ops.finance_record WHERE id=$1 FOR SHARE',[data[k+'Id']])).rows[0];if(!raw||raw.kind!==k)fail('BANK_PREPARATION_SOURCE',422,'Select the reviewed financial profile and chart');const r=await financeRetained(c,mapRow(raw));if(r.root.state!=='accepted'||r.effective?.versionId!==data[k+'VersionId'])fail('BANK_PREPARATION_SOURCE',409,'Current independently accepted financial foundation required');p[k]=pin(r);for(const d of r.effective!.snapshot.data.documents)p.sourceProofs.push(await financeProof(c,ctx,d,clean));}
  const profile=p.profile.snapshot.data,chart=p.chart.snapshot.data,account=chart.accounts.find((a:V)=>a.code===data.bankAccountCode);
  if(profile.currency!=='USD'||profile.bookAuthority!=='quickbooks'||profile.accountingBasis!=='accrual'||chart.profileId!==p.profile.id||chart.profileVersionId!==p.profile.versionId)fail('BANK_PREPARATION_SOURCE',422,'Current USD accrual profile and chart with matching lineage required');
  if(!account||!account.active||!account.postable||account.type!=='asset'||account.control!=='bank')fail('BANK_PREPARATION_ACCOUNT',422,'Select an active postable bank asset/control');
  Object.assign(p,{bankAccountCode:data.bankAccountCode,accountLabel:data.accountLabel,accountMappingVerified:false,format:data.format,matchWindowDays:data.matchWindowDays});
 }else{
  let importRecord:V|null=null,policyRecord:V;
  if(kind==='import')policyRecord=await selected(c,data.policyId,data.policyVersionId,'policy');
  else{importRecord=await selected(c,data.importId,data.importVersionId,'import');const d=importRecord.effective.snapshot.data;policyRecord=await selected(c,d.policyId,d.policyVersionId,'policy');}
  const policySnapshot=policyRecord.effective.snapshot,freshPolicy=await bankPreparationPacket(c,ctx,'policy',policySnapshot.data,clean,policyRecord.id);
  if(stableJSON(freshPolicy)!==stableJSON(policySnapshot.packet))fail('BANK_PREPARATION_SOURCE_CHANGED',409,'Refresh and independently review the changed bank policy');
  p.policy=pin(policyRecord);for(const k of ['profile','chart','bankAccountCode','accountLabel','accountMappingVerified','format','matchWindowDays'])p[k]=freshPolicy[k];p.sourceProofs.push(...freshPolicy.documents,...freshPolicy.sourceProofs);
  if(kind==='import'){
   const source=await bankCSVBytes(c,data.sourceDocument),parsed=parseBankCSV(source.bytes,data.startsOn,data.endsOn);
   Object.assign(p,parsed,{startsOn:data.startsOn,endsOn:data.endsOn,openingCents:data.openingCents,closingCents:data.closingCents,bankControlDifferenceCents:(BigInt(data.openingCents)+BigInt(parsed.movementCents)-BigInt(data.closingCents)).toString()});
  }else{
   const s=importRecord!.effective.snapshot,freshImport=await bankPreparationPacket(c,ctx,'import',s.data,clean,importRecord!.id);
   if(stableJSON(freshImport)!==stableJSON(s.packet))fail('BANK_PREPARATION_SOURCE_CHANGED',409,'Refresh and independently review the changed statement import');
   p.import=pin(importRecord!);p.sourceProofs.push(...freshImport.documents,...freshImport.sourceProofs);
   p.bookLedgerMode=integratedBankLedgerMode;
   p.bookRows=await bankBookRows(c,p.bankAccountCode,p.profile.id,s.data.endsOn,undefined,undefined,p.bookLedgerMode);
   // Refresh current access and scan status while retaining original immutable
   // packet branches inside each row for recursive historical authorization.
   const proofKeys=new Set(p.sourceProofs.map((d:V)=>d.jobId+':'+d.documentId+':'+d.versionId));
   for(const row of p.bookRows)if(row.ledger==='adjustment')for(const d of [...row.journalEvidence.packet.documents,...row.journalEvidence.packet.sourceProofs]){
    const key=d.jobId+':'+d.documentId+':'+d.versionId;
    if(!proofKeys.has(key)){p.sourceProofs.push(await financeProof(c,ctx,d,clean));proofKeys.add(key);}
   }
   p.comparison=bankComparison(freshImport,p.bookRows,data.matches,data.bookOpeningCents,p.matchWindowDays);
   p.openingStatus='declared_not_verified';p.preparationReviewed=false;
  }
 }
 await duplicateChecks(c,kind,data,p,recordId);
 p.basisSha256=proposalHash(p);return p;
}

export function assertBankPreparationReview(kind:string,data:V,p:V){
 if(!p.documents.length||[...p.documents,...p.sourceProofs].some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision))fail('BANK_PREPARATION_PROOF',422,'Current clean private statement, source and policy evidence required');
 if(kind==='import'&&p.bankControlDifferenceCents!=='0')fail('BANK_PREPARATION_CONTROL',422,'Statement opening plus imported movement must equal declared closing');
 if(kind==='reconciliation'&&p.comparison.exceptionCount>0&&!data.acknowledgeExceptions)fail('BANK_PREPARATION_EXCEPTIONS',422,'Explicitly acknowledge outstanding activity, declarations and differences before independent preparation review');
}
