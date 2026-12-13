import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {scopedFinanceManifest} from '../finance/manifest.js';
import {scopedBankReviewManifest} from '../bank-reviews/manifest.js';
import {bankReviewCalculation,bankItemKey} from '../bank-reviews/calculation.js';
import {bankFinancialFacts,reviewBookRows,assertBankReviewReview} from '../bank-reviews/packet.js';
import {bankCSVBytes,integratedBankLedgerMode} from '../bank-preparation/packet.js';
import {parseBankCSV} from '../bank-preparation/calculation.js';
import {bankAdjustmentMember,actions} from './service.js';
import {bankAdjustmentRetained,assertBankAdjustmentReview,engine} from './packet.js';
import {kinds,normalizeBankAdjustment,validateBankTreatments,bankAdjustmentCalculation} from './calculation.js';

/** Recovery validates historical facts at capture/review time, rather than applying today's policy to old reviews. */
export async function scopedBankAdjustmentManifest(c:PoolClient,ctx:RequestContext){
 const records=(await c.query('SELECT * FROM roof_ops.bank_adjustment_record ORDER BY id')).rows;
 const versions=(await c.query('SELECT *,created_at::text AS historical_at FROM roof_ops.bank_adjustment_version ORDER BY record_id,number')).rows;
 const commands=(await c.query('SELECT * FROM roof_ops.bank_adjustment_command ORDER BY subject,key')).rows;
 function bad(why:string):never{return fail('BANK_ADJUSTMENT_INTEGRITY',503,'Bank adjustment recovery mismatch: '+why);}
 if(records.length){ctx=await bankAdjustmentMember(c,ctx,'bank-adjustments:export',false);await scopedFinanceManifest(c,ctx);await scopedBankReviewManifest(c,ctx);}
 const activeBranches=new Set((await c.query('SELECT id FROM roof_ops.branch WHERE disabled_at IS NULL')).rows.map(row=>String(row.id)));
 const refs=(values:V[])=>values.map(value=>[value.jobId,value.documentId,value.versionId]);
 function uniqueProofs(values:V[]){
  const byVersion=new Map<string,V>();
  for(const value of values){const previous=byVersion.get(value.versionId);if(previous&&stableJSON(refs([previous]))!==stableJSON(refs([value])))bad('inconsistent inherited evidence identity');byVersion.set(value.versionId,value);}
  return [...byVersion.values()].sort((a,b)=>a.versionId.localeCompare(b.versionId));
 }
 async function pin(p:V,table:string,kind:string,when:string):Promise<V>{
  if(!p)bad('missing '+kind+' pin');
  const version=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE id=$1 AND created_at<=$2`,[p.versionId,when])).rows[0];
  if(!version||version.record_id!==p.id||version.action!=='accept'||version.snapshot?.kind!==kind||version.snapshot?.state!=='accepted'||version.snapshot.effectiveRevision!==version.number||version.snapshot.id!==p.id||version.snapshot.revision!==version.number||version.snapshot.tenantId!==ctx.tenantId||version.snapshot.entityId!==ctx.entityId||proposalHash(version.snapshot)!==version.snapshot_sha256||version.snapshot_sha256!==p.sha256||stableJSON(version.snapshot)!==stableJSON(p.snapshot))bad(kind+' pin or chronology');
  return version.snapshot as V;
 }
 async function currentPin(p:V,table:string,kind:string,when:string){
  await pin(p,table,kind,when);
  const head=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND created_at<=$2 ORDER BY number DESC LIMIT 1`,[p.id,when])).rows[0];
  const s=head?.snapshot;
  if(!head||s?.state!=='accepted'||s.id!==p.id||s.revision!==head.number||s.kind!==kind||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||proposalHash(s)!==head.snapshot_sha256||!Number.isSafeInteger(s.effectiveRevision)||s.effectiveRevision<1||s.effectiveRevision>head.number)bad('dependency was not current accepted at capture/review');
  // Finance discard appends an accepted head retaining an older independent acceptance.
  const effective=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND number=$2 AND created_at<=$3`,[p.id,s.effectiveRevision,when])).rows[0];
  if(!effective||effective.id!==p.versionId||effective.action!=='accept'||effective.snapshot_sha256!==p.sha256||proposalHash(effective.snapshot)!==p.sha256||stableJSON(effective.snapshot)!==stableJSON(p.snapshot))bad('dependency was not current accepted at capture/review');
 }
 async function claims(table:string,when:string){
  const heads=(await c.query(`SELECT DISTINCT ON(record_id) * FROM roof_ops.${table}_version WHERE created_at<=$1 ORDER BY record_id,number DESC`,[when])).rows,out:V[]=[];
  for(const head of heads){
   const s=head.snapshot;
   if(!s||s.id!==head.record_id||s.revision!==head.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||proposalHash(s)!==head.snapshot_sha256)bad('reservation history');
   if(s.state==='voided')continue;out.push(s);
   if(s.effectiveRevision&&s.effectiveRevision!==s.revision){
    const accepted=(await c.query(`SELECT * FROM roof_ops.${table}_version WHERE record_id=$1 AND number=$2 AND created_at<=$3`,[head.record_id,s.effectiveRevision,when])).rows[0];
    if(!accepted||accepted.action!=='accept'||accepted.snapshot?.state!=='accepted'||accepted.snapshot.effectiveRevision!==accepted.number||proposalHash(accepted.snapshot)!==accepted.snapshot_sha256)bad('effective reservation');
    out.push(accepted.snapshot);
   }
  }
  return out;
 }
 async function reservations(s:V,when:string){
  for(const other of await claims('bank_adjustment',when))if(other.id!==s.id){
   if(s.kind==='policy'&&other.kind==='policy'&&other.data.bankPolicyId===s.data.bankPolicyId&&other.data.periodId===s.data.periodId)bad('duplicate bank policy/period treatment policy');
   if(s.kind==='adjustment'&&other.kind==='adjustment'&&(other.data.itemKey===s.data.itemKey||other.packet.bankAccountCode===s.packet.bankAccountCode&&other.data.reference===s.data.reference))bad('duplicate origin or bank-control reference reservation');
  }
  if(s.kind==='adjustment'){
   for(const other of await claims('bank_preparation',when))if(other.kind==='reconciliation'&&other.data.matches.some((match:V)=>'bank:'+other.packet.import.versionId+':'+match.lineId===s.data.itemKey))bad('origin reserved by bank preparation match');
   for(const other of await claims('bank_review',when)){
    if(other.data.previousReviewId===s.packet.review.id)bad('source review was not the current leaf at capture/review');
    if(other.data.matches.some((match:V)=>match.bankKey===s.data.itemKey))bad('origin reserved by bank review match');
   }
  }
 }
 async function evidence(proof:V,when:string,current:boolean){
  if(!proof||typeof proof.branchId!=='string'||!ctx.branchIds.includes(proof.branchId)||!activeBranches.has(proof.branchId))bad('current private branch scope');
  requireGrant(ctx,'documents:read',proof.branchId);
  const row=(await c.query('SELECT v.*,d.job_id,d.retired_at,j.branch_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.job j ON j.tenant_id=d.tenant_id AND j.entity_id=d.entity_id AND j.id=d.job_id JOIN roof_ops.document_content b ON b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id AND b.id=v.object_id WHERE v.id=$1 AND v.created_at<=$2',[proof.versionId,when])).rows[0];
  if(!row||row.document_id!==proof.documentId||row.job_id!==proof.jobId||row.branch_id!==proof.branchId||row.sha256!==proof.sha256||row.byte_length!==proof.byteLength||row.bytes.length!==proof.byteLength||createHash('sha256').update(row.bytes).digest('hex')!==proof.sha256||row.number!==proof.number||row.media_type!==proof.mediaType||row.scan_state!==proof.scanState||row.scan_engine!==proof.scanEngine)bad('private bytes or original scanner verdict');
  const latest=(await c.query('SELECT max(number)::int AS n FROM roof_ops.document_version WHERE document_id=$1 AND created_at<=$2',[proof.documentId,when])).rows[0]?.n;
  if(current&&(latest!==proof.number||proof.scanState!=='clean'||row.retired_at&&new Date(row.retired_at)<=new Date(when)))bad('current clean evidence at capture/review');
  return latest;
 }
 async function nestedVisibility(root:V,when:string){
  const pending:unknown[]=[root],seen=new Set<object>();let count=0;
  while(pending.length){
   const value=pending.pop();if(value===null||typeof value!=='object'||seen.has(value))continue;
   seen.add(value);if(++count>1000000)bad('private proof graph exceeds its bound');
   const object=value as V;
   if(Object.hasOwn(object,'packet')){
    const packet=object.packet;if(!packet||!Array.isArray(packet.documents)||!Array.isArray(packet.sourceProofs))bad('nested private proof references');
    for(const proof of [...packet.documents,...packet.sourceProofs])await evidence(proof,when,false);
   }
   for(const child of Object.values(object))if(child!==null&&typeof child==='object')pending.push(child);
  }
 }
 async function lineage(p:V,when:string){
  const imports=new Map<string,V>(),seen=new Set<string>();let cursor:V|null=p.review;
  while(cursor){
   if(seen.has(cursor.id)||seen.size>=120)bad('review lineage cycle or bound');seen.add(cursor.id);
   await currentPin(cursor,'bank_review','review',when);
   const review=cursor.snapshot,q=review.packet;
   await currentPin(q.source,'bank_preparation','reconciliation',when);
   const source=q.source.snapshot,imported=source.packet.import;
   await currentPin(imported,'bank_preparation','import',when);imports.set(imported.versionId,imported);
   const books=await reviewBookRows(c,q.bankAccountCode,q.profile.id,q.endsOn,when,p.freshnessBookMode??'legacy');
   if(stableJSON(bankFinancialFacts(books,q.endsOn))!==stableJSON(bankFinancialFacts(source.packet.bookRows,q.endsOn)))bad('review through-cutoff financial basis');
   const matches=[...source.data.matches,...review.data.matches.map((match:V)=>{const [,ledger,journalId]=match.bookKey.split(':');return {ledger,journalId};})];
   if(matches.some((match:V)=>!books.find(row=>row.ledger===match.ledger&&row.journalId===match.journalId)?.eligible))bad('review matched source eligibility');
   const calculation=bankReviewCalculation(source.packet,q.previous?.snapshot.packet.calculation??null,books,review.data);
   if(stableJSON(calculation)!==stableJSON(q.calculation))bad('review outstanding or eligibility basis');
   // Runtime requires the source review's own proof to remain current even on draft preparation.
   for(const proof of q.documents)await evidence(proof,when,true);
   assertBankReviewReview('review',review.data,{...q,sourceProofs:[],calculation});
   cursor=q.previous;
  }
  if(!imports.has(p.item.importVersionId)||stableJSON(imports.get(p.item.importVersionId))!==stableJSON(p.originImport))bad('origin import absent from selected review lineage');
 }
 async function dependencies(s:V,when:string){
  const p=s.packet;
  if(s.kind==='adjustment'&&s.data.accountingDate>new Date(when).toISOString().slice(0,10))bad('accounting date was future at capture/review');
  for(const kind of ['profile','chart','period'])await currentPin(p[kind],'finance',kind,when);
  await currentPin(p.bankPolicy,'bank_preparation','policy',when);
  if(s.kind==='adjustment'){
   await currentPin(p.policy,'bank_adjustment','policy',when);
   await lineage(p,when);
  }
 }
 const common=['engine','kind','entityId','currency','purpose','bookAuthority','externalRelease','productionPosting','bankConnected','bankClearanceVerified','externallyReconciled','documents','sourceProofs','basisSha256'];
 const foundations=['profile','chart','period','bankPolicy','bankAccountCode','accountLabel','startsOn','endsOn'];
 for(const version of versions){
  const s=version.snapshot as V,p=s?.packet as V,when=version.historical_at;
  if(!s||!p||proposalHash(s)!==version.snapshot_sha256||s.id!==version.record_id||s.revision!==version.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||!kinds.includes(s.kind)||stableJSON(normalizeBankAdjustment(s.kind,s.data))!==stableJSON(s.data)||p.engine!==engine||p.kind!==s.kind||p.entityId!==ctx.entityId||p.currency!=='USD'||p.purpose!=='synthetic_bank_adjustment'||p.bookAuthority!=='quickbooks'||p.externalRelease!==false||p.productionPosting!==false||p.bankConnected!==false||p.bankClearanceVerified!==false||p.externallyReconciled!==false)bad('version');
  if(p.freshnessBookMode!==undefined&&p.freshnessBookMode!==integratedBankLedgerMode)bad('unsupported freshness mode');
  const expectedFields=[...common,...foundations,...(s.kind==='policy'?['enabled','authority','treatments']:['policy','review','originImport','item','disposition','treatment','calculation','accountingDate','reference',...(p.freshnessBookMode===undefined?[]:['freshnessBookMode'])])].sort();
  if(stableJSON(Object.keys(p).sort())!==stableJSON(expectedFields))bad('packet fields');
  if(!Array.isArray(p.documents)||!Array.isArray(p.sourceProofs))bad('private evidence lists');
  const {basisSha256,...basis}=p;if(proposalHash(basis)!==basisSha256)bad('basis');
  const capture=versions.find(previous=>previous.record_id===version.record_id&&previous.snapshot.packet.basisSha256===p.basisSha256);
  if(!capture)bad('capture');
  await dependencies(s,capture.historical_at);await reservations(s,capture.historical_at);
  await nestedVisibility(s,when);
  if(stableJSON(refs(s.data.documents))!==stableJSON(refs(p.documents)))bad('direct evidence references');
  for(const proof of [...p.documents,...p.sourceProofs]){const currentRevision=await evidence(proof,capture.historical_at,false);if(currentRevision!==proof.documentRevision)bad('captured evidence revision');}
  if(['create','update','submit','accept'].includes(version.action)){await dependencies(s,when);await reservations(s,when);}
  if(['submit','accept'].includes(version.action)){
   for(const proof of [...p.documents,...p.sourceProofs])await evidence(proof,when,true);
   assertBankAdjustmentReview(s.kind,s.data,p);
  }
  const profile=await pin(p.profile,'finance','profile',when),chart=await pin(p.chart,'finance','chart',when),period=await pin(p.period,'finance','period',when),bankPolicy=await pin(p.bankPolicy,'bank_preparation','policy',when);
  const pd=profile.data,cd=chart.data,periodData=period.data,bp=bankPolicy.data;
  if(pd.currency!=='USD'||pd.bookAuthority!=='quickbooks'||pd.accountingBasis!=='accrual'||cd.profileId!==p.profile.id||cd.profileVersionId!==p.profile.versionId||periodData.profileId!==p.profile.id||periodData.profileVersionId!==p.profile.versionId||periodData.requestedState!=='open'||bp.profileId!==p.profile.id||bp.profileVersionId!==p.profile.versionId||bp.chartId!==p.chart.id||bp.chartVersionId!==p.chart.versionId||p.bankAccountCode!==bp.bankAccountCode||p.accountLabel!==bp.accountLabel||p.startsOn!==periodData.startsOn||p.endsOn!==periodData.endsOn)bad('current policy foundation lineage');
  let inherited:V[];
  if(s.kind==='policy'){
   for(const kind of ['profile','chart','period','bankPolicy'])if(s.data[kind+'Id']!==p[kind].id||s.data[kind+'VersionId']!==p[kind].versionId)bad('policy source identity');
   for(const field of ['enabled','authority','treatments'])if(stableJSON(s.data[field])!==stableJSON(p[field]))bad('declared policy treatment');
   validateBankTreatments(s.data,cd,p.bankAccountCode);
   inherited=[...pd.documents,...cd.documents,...periodData.documents,...bankPolicy.packet.documents,...bankPolicy.packet.sourceProofs];
  }else{
   const policy=await pin(p.policy,'bank_adjustment','policy',when),review=await pin(p.review,'bank_review','review',when),origin=await pin(p.originImport,'bank_preparation','import',when),rp=review.packet;
   if(s.data.policyId!==p.policy.id||s.data.policyVersionId!==p.policy.versionId||s.data.reviewId!==p.review.id||s.data.reviewVersionId!==p.review.versionId)bad('adjustment source identity');
   if(s.data.accountingDate!==p.accountingDate||s.data.reference!==p.reference)bad('accounting date or reservation reference');
   for(const field of foundations)if(stableJSON(p[field])!==stableJSON(policy.packet[field]))bad('inherited current treatment foundation');
   validateBankTreatments(policy.data,cd,p.bankAccountCode);assertBankAdjustmentReview('policy',policy.data,policy.packet);
   if(rp.profile.id!==p.profile.id||rp.chart.id!==p.chart.id||rp.policy.id!==p.bankPolicy.id||rp.bankAccountCode!==p.bankAccountCode||rp.entityId!==ctx.entityId)bad('historical review and current treatment identity');
   const item=rp.calculation.closingOutstanding.find((candidate:V)=>candidate.key===s.data.itemKey&&candidate.side==='bank'),disposition=rp.calculation.dispositions.find((candidate:V)=>candidate.itemKey===s.data.itemKey);
   if(!item||!disposition||stableJSON(item)!==stableJSON(p.item)||stableJSON(disposition)!==stableJSON(p.disposition)||!['bank_fee','interest','source_correction'].includes(disposition.classification))bad('selected outstanding item or reviewed disposition');
   const bytes=await bankCSVBytes(c,origin.data.sourceDocument),parsed=parseBankCSV(bytes.bytes,origin.data.startsOn,origin.data.endsOn);
   const line=parsed.lines.find(candidate=>candidate.lineId===item.lineId);
   if(!line||item.key!==bankItemKey(p.originImport.versionId,line.lineId)||item.importVersionId!==p.originImport.versionId||item.date!==line.postedDate||['lineId','externalId','postedDate','description','amountCents'].some(field=>line[field as keyof typeof line]!==item[field]))bad('original retained bank observation');
   for(const field of ['format','sourceSha256','byteLength','lines','movementCents','duplicateLikeCount'])if(stableJSON(parsed[field as keyof typeof parsed])!==stableJSON(origin.packet[field]))bad('original CSV '+field);
   const calculation=bankAdjustmentCalculation(s.data,{...policy.data,bankAccountCode:p.bankAccountCode},item,disposition,periodData,rp.endsOn);
   if(stableJSON(calculation)!==stableJSON(p.calculation)||stableJSON(calculation.treatment)!==stableJSON(p.treatment))bad('balanced proposed calculation');
   inherited=[...policy.packet.documents,...policy.packet.sourceProofs,...rp.documents,...rp.sourceProofs,...origin.packet.documents,...origin.packet.sourceProofs];
  }
  if(stableJSON(refs(uniqueProofs(inherited)))!==stableJSON(refs(p.sourceProofs)))bad('inherited evidence identities or order');
  if(s.state==='accepted'){assertBankAdjustmentReview(s.kind,s.data,p);if(!s.reviewedBy||s.reviewedBy===s.preparedBy||!s.reviewNotes)bad('independent review');}
 }
 for(const raw of records){
  const record=mapRow(raw) as V,history=versions.filter(version=>version.record_id===record.id);
  if(history.length!==record.revision||history.some((version,index)=>version.number!==index+1)||stableJSON(history.at(-1)?.snapshot)!==stableJSON(record))bad('contiguous root/version history');
  await bankAdjustmentRetained(c,record);
  const initial=history[0].snapshot,identity=record.kind==='policy'?['bankPolicyId','profileId','chartId','periodId']:['itemKey'];
  for(let index=0;index<history.length;index++){
   const version=history[index]!,s=version.snapshot,previous=history[index-1]?.snapshot;
   if(s.kind!==record.kind||identity.some(field=>stableJSON(s.data[field])!==stableJSON(initial.data[field]))||!(actions as readonly string[]).includes(version.action))bad('immutable identity or action');
   if(!index){if(version.action!=='create'||s.state!=='draft'||s.preparedBy!==version.actor||s.effectiveRevision!==null)bad('initial draft');}
   else{
    const expectedState:V={update:['draft','draft'],submit:['draft','in_review'],accept:['in_review','accepted'],reject:['in_review','draft'],revise:[['accepted','in_review'],'draft'],void:[['draft','in_review'],'voided']},transition=expectedState[version.action];
    if(!transition||!(Array.isArray(transition[0])?transition[0]:[transition[0]]).includes(previous.state)||s.state!==transition[1])bad('lifecycle transition');
    if(version.action!=='update'&&['data','packet','preparedBy'].some(field=>stableJSON(s[field])!==stableJSON(previous[field])))bad('frozen transition payload');
    if(version.action==='update'){
     const changed=['data','packet'].some(field=>stableJSON(s[field])!==stableJSON(previous[field]));
     if(s.preparedBy!==(changed?version.actor:previous.preparedBy))bad('preparer attribution');
    }
    if(version.action==='void'&&previous.effectiveRevision)bad('accepted proposal void');
    if(version.action!=='accept'&&s.effectiveRevision!==previous.effectiveRevision)bad('retained effective acceptance');
   }
   if(version.action==='accept'&&(s.reviewedBy!==version.actor||s.state!=='accepted'||s.effectiveRevision!==version.number||s.reviewNotes!==version.reason))bad('accept action');
   if(s.state!=='accepted'&&s.reviewedBy!==null)bad('pending reviewer attribution');
   if(['revise','reject'].includes(version.action)&&s.reviewNotes!==version.reason)bad('correction or rejection reason');
   if(s.state==='accepted'){
    const accepted=history.find(candidate=>candidate.number===s.effectiveRevision);
    if(!accepted||accepted.action!=='accept'||['packet','data','preparedBy','reviewedBy','reviewNotes'].some(field=>stableJSON(s[field])!==stableJSON(accepted.snapshot[field])))bad('effective acceptance');
   }
  }
 }
 const seen=new Set<string>();
 for(const command of commands){
  const version=versions.find(candidate=>candidate.id===command.response?.versionId);
  if(!version||seen.has(version.id)||version.actor!==command.subject||version.record_id!==command.record_id||stableJSON(version.snapshot)!==stableJSON(command.response.record)||!/^[a-f0-9]{64}$/.test(command.request_hash))bad('command correspondence');
  if(!['create','update'].includes(version.action)){
   const previous=versions.find(candidate=>candidate.record_id===version.record_id&&candidate.number===version.number-1);
   const input={reason:version.reason,...(version.action==='accept'?{sha256:proposalHash(previous?.snapshot)}:{})};
   if(!previous||proposalHash({action:version.action,id:version.record_id,expected:version.number-1,p:input})!==command.request_hash)bad('review command request hash');
  }
  seen.add(version.id);
 }
 if(seen.size!==versions.length||versions.some(version=>!records.some(record=>record.id===version.record_id)))bad('command or root count');
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};
}
export const bankAdjustmentManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedBankAdjustmentManifest(c,ctx),true);
export const validateBankAdjustmentManifest=bankAdjustmentManifest;
