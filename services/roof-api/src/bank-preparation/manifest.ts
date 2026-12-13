import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {scopedCashShadowManifest} from '../cash-shadow/manifest.js';
import {scopedDisbursementShadowManifest} from '../disbursement-shadow/manifest.js';
import {bankPreparationMember,bankPreparationPrivateVisibility} from './service.js';
import {bankCSVBytes,bankBookRows,bankPreparationRetained,engine,assertBankPreparationReview,integratedBankLedgerMode} from './packet.js';
import {normalizeBankPreparation,parseBankCSV,bankComparison} from './calculation.js';

export async function scopedBankPreparationManifest(c:PoolClient,ctx:RequestContext){
 const records=(await c.query('SELECT * FROM roof_ops.bank_preparation_record ORDER BY id')).rows,versions=(await c.query('SELECT *,created_at::text AS historical_at FROM roof_ops.bank_preparation_version ORDER BY record_id,number')).rows,commands=(await c.query('SELECT * FROM roof_ops.bank_preparation_command ORDER BY subject,key')).rows;
 const bad=(why:string):never=>fail('BANK_PREPARATION_INTEGRITY',503,'Bank preparation recovery mismatch: '+why);
 if(records.length){ctx=await bankPreparationMember(c,ctx,'bank-preparation:export',false);await scopedCashShadowManifest(c,ctx);await scopedDisbursementShadowManifest(c,ctx);}
 async function checkPin(pin:V,table:string,kind:string,at:Date){
  if(!pin)bad('missing '+kind+' pin');
  const v=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE id=$1`,[pin.versionId])).rows[0];
  if(!v||v.record_id!==pin.id||v.action!=='accept'||v.snapshot?.state!=='accepted'||v.snapshot?.effectiveRevision!==v.number||v.snapshot.kind!==kind||proposalHash(v.snapshot)!==v.snapshot_sha256||v.snapshot_sha256!==pin.sha256||stableJSON(v.snapshot)!==stableJSON(pin.snapshot)||new Date(v.created_at)>at)bad(kind+' pin');
  return v.snapshot as V;
 }
 for(const v of versions){
  const s=v.snapshot as V,p=s.packet as V,at=new Date(v.created_at),normalized=normalizeBankPreparation(s.kind,s.data);
  await bankPreparationPrivateVisibility(c,ctx,s);
  if(proposalHash(s)!==v.snapshot_sha256||s.id!==v.record_id||s.revision!==v.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||stableJSON(normalized)!==stableJSON(s.data)||p.engine!==engine||p.kind!==s.kind||p.entityId!==ctx.entityId||p.currency!=='USD'||p.purpose!=='synthetic_bank_preparation'||p.bookAuthority!=='quickbooks'||p.externalRelease!==false||p.productionPosting!==false||p.bankConnected!==false||p.bankClearanceVerified!==false||p.externallyReconciled!==false)bad('version');
  const {basisSha256,...basis}=p;if(proposalHash(basis)!==basisSha256)bad('basis');
  const refs=(ds:V[])=>ds.map(d=>[d.jobId,d.documentId,d.versionId]);if(stableJSON(refs(s.data.documents))!==stableJSON(refs(p.documents)))bad('evidence references');
  for(const d of [...p.documents,...p.sourceProofs]){
   const row=(await c.query('SELECT v.*,d.job_id,j.branch_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.job j ON j.tenant_id=d.tenant_id AND j.entity_id=d.entity_id AND j.id=d.job_id JOIN roof_ops.document_content b ON b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id AND b.id=v.object_id WHERE v.id=$1',[d.versionId])).rows[0];
   if(!row||row.document_id!==d.documentId||row.job_id!==d.jobId||row.branch_id!==d.branchId||!ctx.branchIds.includes(row.branch_id)||row.sha256!==d.sha256||row.byte_length!==d.byteLength||row.bytes.length!==d.byteLength||createHash('sha256').update(row.bytes).digest('hex')!==d.sha256||row.number!==d.number||row.media_type!==d.mediaType||row.scan_state!==d.scanState||row.scan_engine!==d.scanEngine||new Date(row.created_at)>at)bad('private bytes');
  }
  const profile=await checkPin(p.profile,'finance','profile',at),chart=await checkPin(p.chart,'finance','chart',at),account=chart.data.accounts.find((a:V)=>a.code===p.bankAccountCode);
  if(profile.data.currency!=='USD'||profile.data.bookAuthority!=='quickbooks'||profile.data.accountingBasis!=='accrual'||chart.data.profileId!==profile.id||chart.data.profileVersionId!==p.profile.versionId||!account?.active||!account.postable||account.type!=='asset'||account.control!=='bank'||p.accountMappingVerified!==false)bad('account');
  if(s.kind==='policy'){
   for(const k of ['bankAccountCode','accountLabel','format','matchWindowDays'])if(stableJSON(p[k])!==stableJSON(s.data[k]))bad('policy:'+k);
   if(s.data.profileId!==p.profile.id||s.data.profileVersionId!==p.profile.versionId||s.data.chartId!==p.chart.id||s.data.chartVersionId!==p.chart.versionId)bad('policy sources');
   const expected=[...profile.data.documents,...chart.data.documents];if(stableJSON(refs(expected))!==stableJSON(refs(p.sourceProofs)))bad('policy proofs');
  }else{
   const policy=await checkPin(p.policy,'bank_preparation','policy',at);
   for(const k of ['profile','chart','bankAccountCode','accountLabel','accountMappingVerified','format','matchWindowDays'])if(stableJSON(p[k])!==stableJSON(policy.packet[k]))bad('inherited policy:'+k);
   const inherited=[...policy.packet.documents,...policy.packet.sourceProofs];
   if(s.kind==='import'){
    if(s.data.policyId!==p.policy.id||s.data.policyVersionId!==p.policy.versionId)bad('import policy identity');
    const source=await bankCSVBytes(c,s.data.sourceDocument);if(new Date(source.created_at)>at)bad('source chronology');
    const parsed=parseBankCSV(source.bytes,s.data.startsOn,s.data.endsOn);
    for(const k of ['format','sourceSha256','byteLength','lines','movementCents','duplicateLikeCount'])if(stableJSON((parsed as V)[k])!==stableJSON(p[k]))bad('CSV:'+k);
    for(const k of ['startsOn','endsOn','openingCents','closingCents'])if(p[k]!==s.data[k])bad('statement declarations');
    if(p.bankControlDifferenceCents!==(BigInt(p.openingCents)+BigInt(p.movementCents)-BigInt(p.closingCents)).toString()||stableJSON(refs(p.sourceProofs))!==stableJSON(refs(inherited)))bad('statement control');
   }else{
    const imported=await checkPin(p.import,'bank_preparation','import',at);
    if(s.data.importId!==p.import.id||s.data.importVersionId!==p.import.versionId||imported.data.policyId!==p.policy.id||imported.data.policyVersionId!==p.policy.versionId)bad('reconciliation sources');
    const expected=[...inherited,...imported.packet.documents,...imported.packet.sourceProofs];
    if(p.bookLedgerMode===integratedBankLedgerMode){
     const seen=new Set(expected.map((d:V)=>[d.jobId,d.documentId,d.versionId].join(':')));
     for(const row of p.bookRows.filter((r:V)=>r.ledger==='adjustment')){
      const packet=row.journalEvidence?.packet;if(!packet||!Array.isArray(packet.documents)||!Array.isArray(packet.sourceProofs))bad('adjustment journal private proofs');
      for(const d of [...packet.documents,...packet.sourceProofs]){const key=[d.jobId,d.documentId,d.versionId].join(':');if(!seen.has(key)){seen.add(key);expected.push(d);}}
     }
    }
    if(stableJSON(refs(p.sourceProofs))!==stableJSON(refs(expected)))bad('reconciliation proofs');
    const basisVersion=versions.find(old=>old.record_id===v.record_id&&old.snapshot.packet.basisSha256===p.basisSha256);
    if(!basisVersion)bad('comparison capture');
    if(p.bookLedgerMode!==undefined&&p.bookLedgerMode!==integratedBankLedgerMode)bad('unsupported bank ledger mode');
    const bookRows=await bankBookRows(c,p.bankAccountCode,p.profile.id,imported.data.endsOn,p.bookRows,basisVersion!.historical_at,p.bookLedgerMode??'legacy');
    if(stableJSON(bookRows)!==stableJSON(p.bookRows)||stableJSON(bankComparison(imported.packet,bookRows,s.data.matches,s.data.bookOpeningCents,p.matchWindowDays))!==stableJSON(p.comparison)||p.preparationReviewed!==false||p.openingStatus!=='declared_not_verified')bad('comparison');
   }
  }
  if(s.state==='accepted'){assertBankPreparationReview(s.kind,s.data,p);if(!s.reviewedBy||s.reviewedBy===s.preparedBy||!s.reviewNotes)bad('independent review');}
 }
 for(const raw of records){const r=mapRow(raw) as V,h=versions.filter(v=>v.record_id===r.id);if(h.length!==r.revision||h.some((v,i)=>v.number!==i+1)||stableJSON(h.at(-1)?.snapshot)!==stableJSON(r))bad('history');await bankPreparationRetained(c,r);for(const v of h){const s=v.snapshot;if(s.kind!==r.kind)bad('kind');const frozen=r.kind==='policy'?['profileId','bankAccountCode']:r.kind==='import'?['policyId','startsOn','endsOn']:['importId'];if(frozen.some(k=>stableJSON(s.data[k])!==stableJSON(h[0].snapshot.data[k])))bad('identity');if(v.action==='accept'&&(s.reviewedBy!==v.actor||s.state!=='accepted'||s.effectiveRevision!==v.number))bad('accept action');if(s.state==='accepted'){const a=h.find(a=>a.number===s.effectiveRevision);if(!a||a.action!=='accept'||['packet','data','preparedBy','reviewedBy','reviewNotes'].some(k=>stableJSON(s[k])!==stableJSON(a.snapshot[k])))bad('effective');}}}
 const seen=new Set();for(const cmd of commands){const v=versions.find(v=>v.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad('command');seen.add(v.id);}if(seen.size!==versions.length)bad('command count');
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};
}
export const bankPreparationManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedBankPreparationManifest(c,ctx),true);
