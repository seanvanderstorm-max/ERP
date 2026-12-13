import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {scopedBankAdjustmentManifest} from '../bank-adjustments/manifest.js';
import {bankFinancialFacts,reviewBookRows,assertBankReviewReview} from '../bank-reviews/packet.js';
import {bankReviewCalculation} from '../bank-reviews/calculation.js';
import {integratedBankLedgerMode} from '../bank-preparation/packet.js';
import {bankAdjustmentPrivateVisibility} from '../bank-adjustments/service.js';
import {bankAdjustmentShadowMember} from './service.js';
import {bankAdjustmentShadowRetained,normalizeBankAdjustmentShadow,assertBankAdjustmentShadowReview,bankAdjustmentShadowJournals} from './packet.js';
export async function scopedBankAdjustmentShadowManifest(c:PoolClient,ctx:RequestContext){
 const records=(await c.query('SELECT * FROM roof_ops.bank_adjustment_shadow_record ORDER BY id')).rows,versions=(await c.query('SELECT *,created_at::text AS historical_at FROM roof_ops.bank_adjustment_shadow_version ORDER BY record_id,number')).rows,commands=(await c.query('SELECT * FROM roof_ops.bank_adjustment_shadow_command ORDER BY subject,key')).rows,journals=await bankAdjustmentShadowJournals(c);
 const bad=(why:string):never=>fail('BANK_ADJUSTMENT_SHADOW_INTEGRITY',503,'Bank adjustment shadow recovery mismatch: '+why);
 if(records.length){ctx=await bankAdjustmentShadowMember(c,ctx,'bank-adjustment-shadow:export',false);await scopedBankAdjustmentManifest(c,ctx);}
 async function pin(p:V,table:string,kind:string,when:string,current:boolean){
  const v=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE id=$1 AND created_at<=$2`,[p?.versionId,when])).rows[0];if(!v||v.record_id!==p.id||v.action!=='accept'||v.snapshot?.kind!==kind||v.snapshot?.state!=='accepted'||v.snapshot.effectiveRevision!==v.number||proposalHash(v.snapshot)!==p.sha256||v.snapshot_sha256!==p.sha256||stableJSON(v.snapshot)!==stableJSON(p.snapshot))bad('source acceptance');
  if(current){const h=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND created_at<=$2 ORDER BY number DESC LIMIT 1`,[p.id,when])).rows[0];if(!h||h.snapshot?.state!=='accepted'||h.snapshot.id!==p.id||h.snapshot.kind!==kind||h.snapshot.revision!==h.number||h.snapshot.tenantId!==ctx.tenantId||h.snapshot.entityId!==ctx.entityId||proposalHash(h.snapshot)!==h.snapshot_sha256)bad('source pending at capture/review');const e=(await c.query(`SELECT id FROM roof_ops.${table}_version WHERE record_id=$1 AND number=$2 AND created_at<=$3`,[p.id,h.snapshot.effectiveRevision,when])).rows[0];if(e?.id!==p.versionId)bad('source not current at capture/review');}
 }
 async function evidence(d:V,when:string,clean:boolean){const r=(await c.query('SELECT v.*,d.job_id,d.retired_at,j.branch_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.id=v.document_id AND d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id JOIN roof_ops.job j ON j.id=d.job_id AND j.tenant_id=d.tenant_id AND j.entity_id=d.entity_id JOIN roof_ops.document_content b ON b.id=v.object_id AND b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id WHERE v.id=$1 AND v.created_at<=$2',[d.versionId,when])).rows[0];if(!r||r.document_id!==d.documentId||r.job_id!==d.jobId||r.branch_id!==d.branchId||r.sha256!==d.sha256||r.byte_length!==d.byteLength||r.bytes.length!==d.byteLength||r.number!==d.number||r.media_type!==d.mediaType||createHash('sha256').update(r.bytes).digest('hex')!==d.sha256||r.scan_state!==d.scanState||r.scan_engine!==d.scanEngine)bad('private evidence bytes or verdict');const latest=(await c.query('SELECT max(number)::int n FROM roof_ops.document_version WHERE document_id=$1 AND created_at<=$2',[d.documentId,when])).rows[0].n;if(clean&&(latest!==d.number||d.scanState!=='clean'||r.retired_at&&new Date(r.retired_at)<=new Date(when)))bad('private evidence was not current and clean');return latest;}
 const refs=(ds:V[])=>ds.map(d=>[d.jobId,d.documentId,d.versionId]);
 async function claims(table:string,when:string){
  const heads=(await c.query(`SELECT DISTINCT ON(record_id) * FROM roof_ops.${table}_version WHERE created_at<=$1 ORDER BY record_id,number DESC`,[when])).rows,out:V[]=[];
  for(const h of heads){const s=h.snapshot;if(!s||s.id!==h.record_id||s.revision!==h.number||proposalHash(s)!==h.snapshot_sha256)bad('reservation history');if(s.state==='voided')continue;out.push(s);if(s.effectiveRevision&&s.effectiveRevision!==s.revision){const e=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND number=$2 AND created_at<=$3`,[h.record_id,s.effectiveRevision,when])).rows[0];if(!e||e.action!=='accept'||proposalHash(e.snapshot)!==e.snapshot_sha256)bad('effective reservation');out.push(e.snapshot);}}
  return out;
 }
 async function adjustmentDependencies(source:V,when:string,mode:string){
  const p=source.snapshot.packet,d=source.snapshot.data;
  for(const k of ['profile','chart','period'])await pin(p[k],'finance',k,when,true);
  await pin(p.bankPolicy,'bank_preparation','policy',when,true);await pin(p.policy,'bank_adjustment','policy',when,true);
  const reviews=await claims('bank_review',when);
  if(reviews.some(r=>r.data.previousReviewId===p.review.id||r.data.matches.some((m:V)=>m.bankKey===d.itemKey)))bad('source review leaf or match reservation changed');
  for(const r of await claims('bank_preparation',when))if(r.kind==='reconciliation'&&r.data.matches.some((m:V)=>'bank:'+r.packet.import.versionId+':'+m.lineId===d.itemKey))bad('source bank match reserved');
  for(const r of await claims('bank_adjustment',when))if(r.id!==source.id&&r.kind==='adjustment'&&(r.data.itemKey===d.itemKey||r.packet.bankAccountCode===p.bankAccountCode&&r.data.reference===d.reference))bad('source origin or reference reserved');
  let review:V|null=p.review;const seen=new Set<string>();
  while(review){if(seen.has(review.id)||seen.size>=120)bad('review lineage');seen.add(review.id);await pin(review,'bank_review','review',when,true);const q:V=review.snapshot.packet;await pin(q.source,'bank_preparation','reconciliation',when,true);await pin(q.source.snapshot.packet.import,'bank_preparation','import',when,true);
   const books=await reviewBookRows(c,q.bankAccountCode,q.profile.id,q.endsOn,when,mode),sourcePacket=q.source.snapshot.packet;if(stableJSON(bankFinancialFacts(books,q.endsOn))!==stableJSON(bankFinancialFacts(sourcePacket.bookRows,q.endsOn)))bad('source financial facts changed');
   const matches=[...q.source.snapshot.data.matches,...review.snapshot.data.matches.map((m:V)=>{const [,ledger,journalId]=m.bookKey.split(':');return {ledger,journalId};})];if(matches.some((m:V)=>!books.find(r=>r.ledger===m.ledger&&r.journalId===m.journalId)?.eligible))bad('source match ineligible');
   const calc=bankReviewCalculation(sourcePacket,q.previous?.snapshot.packet.calculation??null,books,review.snapshot.data);if(stableJSON(calc)!==stableJSON(q.calculation))bad('source review calculation changed');for(const proof of q.documents)await evidence(proof,when,true);assertBankReviewReview('review',review.snapshot.data,{...q,sourceProofs:[],calculation:calc});review=q.previous;
  }
  for(const proof of [...p.documents,...p.sourceProofs])await evidence(proof,when,true);
 }
 for(const v of versions){const s=v.snapshot as V,p=s.packet,when=v.historical_at;if(!p||s.id!==v.record_id||s.revision!==v.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||proposalHash(s)!==v.snapshot_sha256||stableJSON(normalizeBankAdjustmentShadow(s.kind,s.data))!==stableJSON(s.data)||p.engine!=='bank-adjustment-shadow-v1'||p.kind!==s.kind||p.entityId!==ctx.entityId||p.currency!=='USD'||p.purpose!=='synthetic_bank_adjustment_shadow'||p.bookAuthority!=='quickbooks'||p.productionPosting!==false||p.externalRelease!==false||p.bankClearanceVerified!==false||p.bankReviewIntegrated!==(p.freshnessBookMode===integratedBankLedgerMode))bad('version fields');const {basisSha256,...basis}=p;if(proposalHash(basis)!==basisSha256)bad('basis');await bankAdjustmentPrivateVisibility(c,ctx,s);
  const capture=versions.find(x=>x.record_id===v.record_id&&x.snapshot.packet.basisSha256===p.basisSha256);if(!capture)bad('basis capture');
  if(p.freshnessBookMode!==undefined&&p.freshnessBookMode!==integratedBankLedgerMode)bad('unsupported freshness mode');
  let actionTime=when;
  if(v.action==='post'){
   // Runtime checked its source immediately before inserting this request's journal.
   // The immutable post version is recorded after that INSERT in the same transaction.
   const j=(await c.query("SELECT (created_at - interval '1 microsecond')::text AS before_at FROM roof_ops.bank_adjustment_shadow_journal WHERE request_id=$1 AND created_at<=$2",[s.id,when])).rows;
   if(j.length!==1)bad('posting chronology');actionTime=j[0].before_at;
  }
  for(const timestamp of [...new Set([capture.historical_at,...(['create','update','submit','accept','post'].includes(v.action)?[actionTime]:[])])]){
   for(const kind of ['profile','chart','period'])await pin(p[kind],'finance',kind,timestamp,true);
   if(s.kind!=='policy'){
    await pin(p.policy,'bank_adjustment_shadow','policy',timestamp,true);
    if(s.kind!=='reversal'){await pin(p.source,'bank_adjustment','adjustment',timestamp,true);await adjustmentDependencies(p.source,timestamp,p.freshnessBookMode??'legacy');}
    const prior=(await c.query('SELECT * FROM roof_ops.bank_adjustment_shadow_journal WHERE created_at<=$1 AND request_id<>$2 ORDER BY created_at,id',[timestamp,s.id])).rows;
    if(s.kind==='entry'&&prior.some(j=>j.source_id===p.source.id)||s.kind!=='reversal'&&prior.some(j=>j.kind!=='reversal'&&j.source_id===p.source.id&&j.source_version_id===p.source.versionId))bad('source journal reservation');
    if(s.kind!=='entry'){
     const target=prior.find(j=>j.id===s.data.targetJournalId);if(!target||target.kind==='reversal')bad('target chronology');
     const reversed=prior.some(j=>j.kind==='reversal'&&j.target_id===target.id);
     if(s.kind==='reversal'&&reversed||s.kind==='replacement'&&(!reversed||prior.some(j=>j.kind==='replacement'&&j.target_id===target.id)))bad('target reservation chronology');
     // P6H requests must not reverse an identity already consumed by a
     // retained comparison, including its effective acceptance while a
     // correction is pending. Earlier immutable requests used the P6G rules.
     if(s.kind==='reversal'&&p.freshnessBookMode===integratedBankLedgerMode){
      const key='book:adjustment:'+target.id;
      for(const r of await claims('bank_preparation',timestamp))if(r.kind==='reconciliation'&&r.data.matches.some((m:V)=>m.ledger==='adjustment'&&m.journalId===target.id))bad('reversal target reserved by bank reconciliation');
      for(const r of await claims('bank_review',timestamp))if(r.data.matches.some((m:V)=>m.bookKey===key)||r.data.reversalPairs.some((m:V)=>m.bookKey===key||m.reversalKey===key)||r.data.openingBookItems.some((m:V)=>m.ledger==='adjustment'&&m.journalId===target.id))bad('reversal target reserved by bank review');
     }
    }
   }
  }
  if(!Array.isArray(p.documents)||!Array.isArray(p.sourceProofs)||stableJSON(refs(p.documents))!==stableJSON(refs(s.data.documents)))bad('direct evidence references');
  let inherited:V[]=[];
  if(s.kind==='policy')inherited=[...p.profile.snapshot.data.documents,...p.chart.snapshot.data.documents,...p.period.snapshot.data.documents];
  else{inherited=[...p.policy.snapshot.packet.documents,...p.policy.snapshot.packet.sourceProofs];const parent=s.kind==='reversal'?p.target?.packet:p.source?.snapshot.packet;if(!parent)bad('inherited evidence source');inherited.push(...parent.documents,...parent.sourceProofs);}
  if(stableJSON(refs(inherited))!==stableJSON(refs(p.sourceProofs)))bad('inherited evidence references');
  for(const d of [...p.documents,...p.sourceProofs])if(await evidence(d,capture.historical_at,false)!==d.documentRevision)bad('captured evidence revision');
  if(['submit','accept','post'].includes(v.action)){assertBankAdjustmentShadowReview(s.kind,s.data,p);for(const d of [...p.documents,...p.sourceProofs])await evidence(d,when,true);}
  const profile=p.profile.snapshot.data,chart=p.chart.snapshot.data,period=p.period.snapshot.data;if(profile.currency!=='USD'||profile.bookAuthority!=='quickbooks'||profile.accountingBasis!=='accrual'||chart.profileId!==p.profile.id||chart.profileVersionId!==p.profile.versionId||period.profileId!==p.profile.id||period.profileVersionId!==p.profile.versionId||period.requestedState!=='open'||p.startsOn!==period.startsOn||p.endsOn!==period.endsOn)bad('foundation');
  if(s.kind==='policy'){if(p.enabled!==s.data.enabled||p.authority!==s.data.authority)bad('policy declaration');for(const k of ['profile','chart','period'])if(s.data[k+'Id']!==p[k].id||s.data[k+'VersionId']!==p[k].versionId)bad('policy pin');}
  else{if(s.data.policyId!==p.policy.id||s.data.policyVersionId!==p.policy.versionId||s.data.accountingDate!==p.accountingDate||p.accountingDate<p.startsOn||p.accountingDate>p.endsOn||p.accountingDate>new Date(when).toISOString().slice(0,10))bad('journal date or policy');for(const k of ['profile','chart','period'])if(stableJSON(p[k])!==stableJSON(p.policy.snapshot.packet[k]))bad('posting policy lineage');
   if(s.kind==='reversal'){const target=journals.find(j=>j.id===s.data.targetJournalId);if(!target||target.kind==='reversal'||p.target?.id!==target.id||p.target.sha256!==target.sha256||stableJSON(p.target.packet)!==stableJSON(target.payload)||stableJSON(p.source)!==stableJSON(target.payload.source)||stableJSON(p.rows)!==stableJSON(target.payload.rows.map((r:V)=>({...r,debitCents:r.creditCents,creditCents:r.debitCents})))||p.bankAccountCode!==target.payload.bankAccountCode||p.accountingDate<target.payload.accountingDate)bad('reversal target or rows');}
   else{const source=p.source.snapshot,sp=source.packet;if(s.data.adjustmentId!==p.source.id||s.data.adjustmentVersionId!==p.source.versionId||stableJSON(p.rows)!==stableJSON(sp.calculation.rows)||p.bankAccountCode!==sp.bankAccountCode||p.accountingDate<source.data.accountingDate||['profile','chart','period'].some(k=>stableJSON(p[k])!==stableJSON(sp[k])))bad('derived adjustment rows');if(s.kind==='replacement'){const target=journals.find(j=>j.id===s.data.targetJournalId);if(!target||target.source_id!==p.source.id||target.source_version_id===p.source.versionId||p.target?.id!==target.id||p.target.sha256!==target.sha256||stableJSON(p.target.packet)!==stableJSON(target.payload))bad('replacement lineage');}}
  }
 }
 for(const raw of records){const r=mapRow(raw) as V,history=versions.filter(v=>v.record_id===r.id);await bankAdjustmentShadowRetained(c,r);if(history.length!==r.revision||history.some((v,i)=>v.number!==i+1)||stableJSON(history.at(-1)?.snapshot)!==stableJSON(r))bad('root/history');
  for(let i=0;i<history.length;i++){const v=history[i]!,s=v.snapshot,previous=history[i-1]?.snapshot;
   if(s.kind!==r.kind||['policyId','profileId','adjustmentId','targetJournalId'].some(k=>stableJSON(s.data[k])!==stableJSON(history[0].snapshot.data[k])))bad('immutable identity');
   if(!i){if(v.action!=='create'||s.state!=='draft'||s.preparedBy!==v.actor||s.effectiveRevision!==null)bad('initial draft');}
   else{const states:V={update:['draft','draft'],submit:['draft','in_review'],accept:['in_review','accepted'],reject:['in_review','draft'],revise:[['accepted','in_review'],'draft'],void:[['draft','in_review'],'voided'],post:['accepted','posted']},t=states[v.action];if(!t||!(Array.isArray(t[0])?t[0]:[t[0]]).includes(previous.state)||s.state!==t[1])bad('lifecycle transition');
    if(v.action!=='update'&&['data','packet','preparedBy'].some(k=>stableJSON(s[k])!==stableJSON(previous[k])))bad('frozen transition');
    if(v.action==='update'){const changed=['data','packet'].some(k=>stableJSON(s[k])!==stableJSON(previous[k]));if(s.preparedBy!==(changed?v.actor:previous.preparedBy))bad('preparer attribution');}
    if(v.action==='void'&&previous.effectiveRevision)bad('void of accepted source');if(v.action!=='accept'&&s.effectiveRevision!==previous.effectiveRevision)bad('effective revision');
   }
   if(v.action==='accept'&&(s.reviewedBy!==v.actor||s.effectiveRevision!==v.number||s.reviewNotes!==v.reason))bad('accept attribution');
   if(['accepted','posted'].includes(s.state)){const accepted=history.find(x=>x.number===s.effectiveRevision);if(!s.reviewedBy||s.reviewedBy===s.preparedBy||!s.reviewNotes||!accepted||accepted.action!=='accept'||['data','packet','preparedBy','reviewedBy','reviewNotes'].some(k=>stableJSON(s[k])!==stableJSON(accepted.snapshot[k])))bad('independent acceptance');}else if(s.reviewedBy!==null)bad('pending reviewer');
   if(['revise','reject'].includes(v.action)&&s.reviewNotes!==v.reason)bad('correction reason');
  }
 }
 for(const j of journals){const history=versions.filter(v=>v.record_id===j.request_id),post=history.find(v=>v.action==='post');if(!post||post.snapshot.state!=='posted'||history.filter(v=>v.action==='post').length!==1||post.snapshot.kind!==j.kind||post.snapshot.packet.source?.id!==j.source_id||post.snapshot.packet.source?.versionId!==j.source_version_id||post.snapshot.data.targetJournalId!==j.target_id)bad('journal post link');const expected={...post.snapshot.packet,requestId:j.request_id,acceptedRevision:post.snapshot.effectiveRevision,preparedBy:post.snapshot.preparedBy,reviewedBy:post.snapshot.reviewedBy,postedBy:post.actor,postingReason:post.reason};if(stableJSON(expected)!==stableJSON(j.payload)||proposalHash(j.payload)!==j.sha256)bad('immutable journal payload');}
 const seen=new Set<string>();for(const cmd of commands){const v=versions.find(x=>x.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.record_id!==cmd.record_id||v.actor!==cmd.subject||stableJSON(v.snapshot)!==stableJSON(cmd.response.record)||!/^[a-f0-9]{64}$/.test(cmd.request_hash))bad('command correspondence');
  if(!['create','update'].includes(v.action)){const previous=versions.find(x=>x.record_id===v.record_id&&x.number===v.number-1);const input={reason:v.reason,...(['accept','post'].includes(v.action)?{sha256:proposalHash(previous?.snapshot)}:{})};if(!previous||proposalHash({action:v.action,id:v.record_id,expected:v.number-1,p:input})!==cmd.request_hash)bad('review request hash');}
  if(v.action==='post'){const journal=journals.find(j=>j.id===cmd.response.journalId);if(!journal||journal.request_id!==v.record_id)bad('post command journal');}else if(cmd.response.journalId!==undefined)bad('unexpected journal command');seen.add(v.id);
 }if(seen.size!==versions.length||versions.filter(v=>v.action==='post').length!==journals.length)bad('missing commands or posted journals');
 return {records,versions,commands,journals,sha256:proposalHash({records,versions,commands,journals})};
}
export const bankAdjustmentShadowManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedBankAdjustmentShadowManifest(c,ctx),true);
