import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {scopedBankPreparationManifest} from '../bank-preparation/manifest.js';
import {bankReviewMember} from './service.js';
import {bankReviewRetained,bankFinancialFacts,reviewBookRows,assertBankReviewReview,engine} from './packet.js';
import {normalizeBankReview,bankReviewCalculation} from './calculation.js';

export async function scopedBankReviewManifest(c:PoolClient,ctx:RequestContext){
 const records=(await c.query('SELECT * FROM roof_ops.bank_review_record ORDER BY id')).rows,versions=(await c.query('SELECT *,created_at::text AS historical_at FROM roof_ops.bank_review_version ORDER BY record_id,number')).rows,commands=(await c.query('SELECT * FROM roof_ops.bank_review_command ORDER BY subject,key')).rows;
 const bad=(why:string):never=>fail('BANK_REVIEW_INTEGRITY',503,'Bank review recovery mismatch: '+why);
 if(records.length){ctx=await bankReviewMember(c,ctx,'bank-reviews:export',false);await scopedBankPreparationManifest(c,ctx);}
 async function pin(p:V,table:string,kind:string,at:Date){
  if(!p)bad('missing '+kind+' pin');const v=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE id=$1`,[p.versionId])).rows[0];
  if(!v||v.record_id!==p.id||v.action!=='accept'||v.snapshot?.kind!==kind||v.snapshot?.state!=='accepted'||v.snapshot?.effectiveRevision!==v.number||proposalHash(v.snapshot)!==v.snapshot_sha256||v.snapshot_sha256!==p.sha256||stableJSON(v.snapshot)!==stableJSON(p.snapshot)||new Date(v.created_at)>at)bad(kind+' pin');
  return v.snapshot as V;
 }
 async function currentPin(p:V,table:string,when:string){
  const latest=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND created_at<=$2 ORDER BY number DESC LIMIT 1`,[p.id,when])).rows[0];
  if(!latest||latest.snapshot?.state!=='accepted'||latest.snapshot.id!==p.id||latest.snapshot.revision!==latest.number||proposalHash(latest.snapshot)!==latest.snapshot_sha256||!Number.isSafeInteger(latest.snapshot.effectiveRevision)||latest.snapshot.effectiveRevision<1||latest.snapshot.effectiveRevision>latest.number)bad('dependency was not current accepted at capture/review');
  // Finance discard appends an accepted head while retaining the preceding
  // effective acceptance. Resolve that pin instead of confusing head and effect.
  const effective=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND number=$2 AND created_at<=$3`,[p.id,latest.snapshot.effectiveRevision,when])).rows[0];
  if(!effective||effective.action!=='accept'||effective.id!==p.versionId||effective.snapshot?.state!=='accepted'||effective.snapshot.effectiveRevision!==effective.number||effective.snapshot_sha256!==p.sha256||proposalHash(effective.snapshot)!==p.sha256||stableJSON(effective.snapshot)!==stableJSON(p.snapshot))bad('dependency was not current accepted at capture/review');
 }
 async function dependencies(p:V,when:string){
  await currentPin(p.source,'bank_preparation',when);await currentPin(p.source.snapshot.packet.import,'bank_preparation',when);
  for(const name of ['policy','profile','chart'])await currentPin(p[name],name==='policy'?'bank_preparation':'finance',when);
  let cursor=p.previous;const seen=new Set<string>();
  while(cursor){if(seen.has(cursor.id)||seen.size>=120)bad('dependency cycle');seen.add(cursor.id);await currentPin(cursor,'bank_review',when);await currentPin(cursor.snapshot.packet.source,'bank_preparation',when);await currentPin(cursor.snapshot.packet.source.snapshot.packet.import,'bank_preparation',when);cursor=cursor.snapshot.packet.previous;}
 }
 async function historicalClaims(table:string,when:string){
  const heads=(await c.query(`SELECT DISTINCT ON(record_id) * FROM roof_ops.${table}_version WHERE created_at<=$1 ORDER BY record_id,number DESC`,[when])).rows,claims:V[]=[];
  for(const h of heads){const s=h.snapshot;if(proposalHash(s)!==h.snapshot_sha256)bad('reservation history');if(s.state==='voided')continue;claims.push(s);if(s.effectiveRevision&&s.effectiveRevision!==s.revision){const e=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND number=$2 AND created_at<=$3`,[h.record_id,s.effectiveRevision,when])).rows[0];if(!e||e.action!=='accept'||e.snapshot.state!=='accepted'||proposalHash(e.snapshot)!==e.snapshot_sha256)bad('effective reservation');claims.push(e.snapshot);}}
  return claims;
 }
 async function reservations(s:V,when:string){
  const banks=new Set(s.data.matches.map((m:V)=>m.bankKey)),books=new Set([...s.data.matches.map((m:V)=>m.bookKey),...s.data.reversalPairs.flatMap((m:V)=>[m.bookKey,m.reversalKey]),...s.data.openingBookItems.map((m:V)=>'book:'+m.ledger+':'+m.journalId)]);
  for(const other of await historicalClaims('bank_review',when))if(other.id!==s.id){
   if(other.data.reconciliationId===s.data.reconciliationId||s.data.previousReviewId&&other.data.previousReviewId===s.data.previousReviewId)bad('duplicate review or successor');
   if(!s.data.previousReviewId&&!other.data.previousReviewId&&other.packet.profile.id===s.packet.profile.id&&other.packet.bankAccountCode===s.packet.bankAccountCode)bad('multiple initial chains');
   if(other.data.matches.some((m:V)=>banks.has(m.bankKey)||books.has(m.bookKey))||other.data.reversalPairs.some((m:V)=>books.has(m.bookKey)||books.has(m.reversalKey)))bad('overlapping review reservations');
  }
  for(const other of await historicalClaims('bank_preparation',when))if(other.kind==='reconciliation')for(const m of other.data.matches)if(banks.has('bank:'+other.packet.import.versionId+':'+m.lineId)||books.has('book:'+m.ledger+':'+m.journalId))bad('overlapping preparation reservation');
 }
 const refs=(ds:V[])=>ds.map(d=>[d.jobId,d.documentId,d.versionId]);
 for(const v of versions){
  const s=v.snapshot as V,p=s.packet as V,at=new Date(v.created_at);
  if(proposalHash(s)!==v.snapshot_sha256||s.id!==v.record_id||s.revision!==v.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||s.kind!=='review'||stableJSON(normalizeBankReview(s.kind,s.data))!==stableJSON(s.data)||p.engine!==engine||p.kind!==s.kind||p.entityId!==ctx.entityId||p.currency!=='USD'||p.purpose!=='synthetic_bank_review'||p.bookAuthority!=='quickbooks'||p.externalRelease!==false||p.productionPosting!==false||p.bankConnected!==false||p.bankClearanceVerified!==false||p.externallyReconciled!==false||p.preparationReviewed!==false||p.laterReversalsEvaluated!==false)bad('version');
  const {basisSha256,...basis}=p;if(proposalHash(basis)!==basisSha256)bad('basis');
  const capture=versions.find(old=>old.record_id===v.record_id&&old.snapshot.packet.basisSha256===p.basisSha256);if(!capture)bad('capture');
  await dependencies(p,capture!.historical_at);await reservations(s,capture!.historical_at);
  const mode=p.source.snapshot.packet.bookLedgerMode??'legacy';
  if(['submit','accept'].includes(v.action)){await dependencies(p,v.historical_at);await reservations(s,v.historical_at);const freshBooks=await reviewBookRows(c,p.bankAccountCode,p.profile.id,p.endsOn,v.historical_at,mode);if(stableJSON(freshBooks)!==stableJSON(p.bookRows))bad('stale book basis at submission or acceptance');}
  if(stableJSON(refs(s.data.documents))!==stableJSON(refs(p.documents)))bad('direct evidence');
  for(const d of [...p.documents,...p.sourceProofs]){
   const r=(await c.query('SELECT v.*,d.job_id,d.retired_at,j.branch_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.job j ON j.tenant_id=d.tenant_id AND j.entity_id=d.entity_id AND j.id=d.job_id JOIN roof_ops.document_content b ON b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id AND b.id=v.object_id WHERE v.id=$1',[d.versionId])).rows[0];
   if(!r||r.document_id!==d.documentId||r.job_id!==d.jobId||r.branch_id!==d.branchId||!ctx.branchIds.includes(r.branch_id)||r.sha256!==d.sha256||r.byte_length!==d.byteLength||r.bytes.length!==d.byteLength||createHash('sha256').update(r.bytes).digest('hex')!==d.sha256||r.number!==d.number||r.media_type!==d.mediaType||r.scan_state!==d.scanState||r.scan_engine!==d.scanEngine||new Date(r.created_at)>at)bad('private bytes or scanner verdict');
   if(s.state==='accepted'){const latest=(await c.query('SELECT max(number)::int AS n FROM roof_ops.document_version WHERE document_id=$1 AND created_at<=$2',[d.documentId,v.historical_at])).rows[0];if(latest.n!==d.number||r.retired_at&&new Date(r.retired_at)<=at)bad('current evidence at acceptance');}
  }
  const source=await pin(p.source,'bank_preparation','reconciliation',at),sp=source.packet,ip=sp.import.snapshot.packet;
  if(s.data.reconciliationId!==p.source.id||s.data.reconciliationVersionId!==p.source.versionId)bad('source identity');
  for(const k of ['profile','chart','policy','bankAccountCode','accountLabel'])if(stableJSON(p[k])!==stableJSON(sp[k]))bad('source '+k);
  if(p.startsOn!==ip.startsOn||p.endsOn!==ip.endsOn)bad('dates');
  const expected=[...sp.documents,...sp.sourceProofs];let previous:V|null=null;
  if(s.data.previousReviewId){
   previous=await pin(p.previous,'bank_review','review',at);
   if(s.data.previousReviewId!==p.previous.id||s.data.previousReviewVersionId!==p.previous.versionId)bad('previous identity');
   const pp=previous.packet;if(pp.entityId!==p.entityId||pp.currency!==p.currency||pp.profile.id!==p.profile.id||pp.policy.id!==p.policy.id||pp.bankAccountCode!==p.bankAccountCode)bad('chain account');
   expected.push(...pp.documents,...pp.sourceProofs);
   let cursor:V|null=p.previous;const seen=new Set<string>([s.id]);
   while(cursor){if(seen.has(cursor.id)||seen.size>=120)bad('cycle or chain bound');seen.add(cursor.id);const node:V=await pin(cursor,'bank_review','review',at),q=node.packet;
    const ancestorBooks=await reviewBookRows(c,q.bankAccountCode,q.profile.id,q.endsOn,capture!.historical_at,mode);
    if(stableJSON(bankFinancialFacts(ancestorBooks,q.endsOn))!==stableJSON(bankFinancialFacts(q.source.snapshot.packet.bookRows,q.endsOn)))bad('ancestor financial basis');
    const ancestorMatches=[...q.source.snapshot.data.matches,...node.data.matches.map((m:V)=>{const [,ledger,journalId]=m.bookKey.split(':');return {ledger,journalId};})];
    if(ancestorMatches.some((m:V)=>!ancestorBooks.find(r=>r.ledger===m.ledger&&r.journalId===m.journalId)?.eligible))bad('ancestor matched source');
    cursor=q.previous;}
  }else if(p.previous!==null)bad('unexpected previous');
  if(stableJSON(refs(p.sourceProofs))!==stableJSON(refs(expected)))bad('inherited proof');
  const books=await reviewBookRows(c,p.bankAccountCode,p.profile.id,p.endsOn,capture!.historical_at,mode);
  if(stableJSON(books)!==stableJSON(p.bookRows)||stableJSON(bankFinancialFacts(books,p.endsOn))!==stableJSON(bankFinancialFacts(sp.bookRows,p.endsOn)))bad('book basis');
  for(const m of source.data.matches)if(!books.find(r=>r.ledger===m.ledger&&r.journalId===m.journalId)?.eligible)bad('source match');
  if(stableJSON(bankReviewCalculation(sp,previous?.packet.calculation??null,books,s.data))!==stableJSON(p.calculation))bad('calculation');
  if(s.state==='accepted'){assertBankReviewReview(s.kind,s.data,p);if(s.reviewedBy===s.preparedBy||!s.reviewedBy||!s.reviewNotes)bad('independent review');}
 }
 for(const raw of records){const r=mapRow(raw) as V,h=versions.filter(v=>v.record_id===r.id);if(h.length!==r.revision||h.some((v,i)=>v.number!==i+1)||stableJSON(h.at(-1)?.snapshot)!==stableJSON(r))bad('history');await bankReviewRetained(c,r);for(const v of h){const s=v.snapshot;if(s.kind!==r.kind||['reconciliationId','previousReviewId'].some(k=>stableJSON(s.data[k])!==stableJSON(h[0].snapshot.data[k])))bad('identity');if(v.action==='accept'&&(s.state!=='accepted'||s.reviewedBy!==v.actor||s.effectiveRevision!==v.number))bad('accept action');if(s.state==='accepted'){const a=h.find(a=>a.number===s.effectiveRevision);if(!a||a.action!=='accept'||['packet','data','preparedBy','reviewedBy','reviewNotes'].some(k=>stableJSON(s[k])!==stableJSON(a.snapshot[k])))bad('effective');}}}
 const seen=new Set();for(const cmd of commands){const v=versions.find(v=>v.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad('command');seen.add(v.id);}if(seen.size!==versions.length)bad('command count');
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};
}
export const bankReviewManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedBankReviewManifest(c,ctx),true);
