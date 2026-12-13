import {validScopeComparison} from './scope-comparison.mjs';
import {validLinkedLocation} from './claim-roof-location.mjs';
import {validWorksheetEvent} from './variance-worksheet.mjs';
import {validStatement} from './carrier-statement-form.mjs';
import {validHeldCheck} from './held-checks.mjs';
import {validMortgageHandoff} from './mortgage-case.mjs';
import {validHeldInstrumentTotals} from './check-instrument-status.mjs';
import {validReturnJournal} from './held-check-returns.mjs';
import {verifyCollectionEvidenceHistory} from './collection-disputes.mjs';
import {validDepreciationHandoff} from './depreciation-file.mjs';
import {authenticRecoverabilityHistory} from './depreciation-recoverability.mjs';
import {validSupplementWorkflow} from './supplement-handoff-workflow.mjs';
import {handoffByteHash,handoffReportHash} from './retained-report-hash.mjs';
import {verifyAuthorityReconciliation} from './amendment-authority-reconciliation.mjs';
export {handoffByteHash,handoffReportHash} from './retained-report-hash.mjs';

export const evidenceNames={carrier_estimate:'Carrier estimate',contractor_scope:'Contractor scope',variance_worksheet:'Variance worksheet',
  carrier_statement:'Carrier settlement statement',supplements:'Supplement',held_checks:'Held-check record'};
const cents=s=>typeof s==='string'&&/^(0|[1-9]\d*)$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const fail=()=>{throw Error('The claim handoff could not be verified. Refresh the preview.');};
function sums(group,fields){
  if(!Array.isArray(group?.items)||group.count!==group.items.length)return false;
  return fields.every(field=>group.count?
    group.items.every(i=>cents(i[field]))&&String(group.items.reduce((s,i)=>s+BigInt(i[field]),0n))===group[field]:
    group[field]===null);
}
export async function verifyHandoff(preview,claim){
  const r=preview?.report;
  if(!hash(preview?.snapshotSha256)||typeof preview?.capturedAt!=='string'||!Number.isFinite(Date.parse(preview.capturedAt))||
    r?.format!=='roofus-claim-handoff-v1'||r.financialEffect!=='none'||r.claim?.id!==claim.id||!hash(r.claim.sha256)||r.job?.id!==claim.jobId||
    r.job.branchId!==claim.branchId||!Array.isArray(r.missingEvidence)||r.missingEvidence.some(k=>!Object.hasOwn(evidenceNames,k))||
    !validScopeComparison({...r.comparison,claimId:claim.id,claimSha256:r.claim.sha256,jobId:claim.jobId,branchId:claim.branchId,financialEffect:'none'},claim)||
    !r.worksheet||!['missing','prepared','approved','returned','superseded'].includes(r.worksheet.status)||
    (r.worksheet.status==='missing'?r.worksheet.latest!==null:!validWorksheetEvent(r.worksheet.latest,claim))||
    (r.carrierStatement!==null&&(r.carrierStatement?.claimId!==claim.id||!validStatement(r.carrierStatement)))||
    !sums(r.supplements,['requestedCents','activeLinkedCents'])||!sums(r.heldChecks,['faceCents','releasedCents','remainingCents'])||
    !r.heldChecks.items.every(e=>validHeldCheck(e,claim)))return fail();
  const codes=new Set();
  for(const item of r.supplements.items){
    if(Object.hasOwn(item,'workflow')&&!validSupplementWorkflow(item.workflow))return fail();
    if(!Array.isArray(item.activeLines)||!item.activeLines.every(l=>{
      if(!validLinkedLocation(l)||codes.has(l.code)||!cents(l.amountCents)||l.amountCents==='0')return false;
      codes.add(l.code);return true;
    })||String(item.activeLines.reduce((sum,l)=>sum+BigInt(l.amountCents),0n))!==item.activeLinkedCents)return fail();
  }
  if(Object.hasOwn(r,'authorityReconciliation'))await verifyAuthorityReconciliation(r.authorityReconciliation,claim);
  if(Object.hasOwn(r,'mortgageCases')&&!validMortgageHandoff(r.mortgageCases,claim,r.heldChecks.items))return fail();
  const activeReturns=new Map();
  if(Object.hasOwn(r,'heldCheckReturns')){
    const groups=new Map(),heads=new Map(r.heldChecks.items.map(c=>[c.checkId,c]));
    if(!Array.isArray(r.heldCheckReturns)||!r.heldCheckReturns.length||!await verifyCollectionEvidenceHistory(r.heldCheckReturns))return fail();
    for(const event of r.heldCheckReturns){
      if(!heads.has(event.checkId))return fail();const list=groups.get(event.checkId)??[];list.push(event);groups.set(event.checkId,list);
    }
    for(const [checkId,events] of groups){
      const active=r.heldChecks.instrumentStatuses?.[checkId]?.returnedCheck??null;
      if(!validReturnJournal(events,active,claim,heads.get(checkId)))return fail();
      if(active)activeReturns.set(checkId,active);
    }
  }
  if(!validHeldInstrumentTotals(r.heldChecks,r.mortgageCases,activeReturns))return fail();
  if(Object.hasOwn(r,'depreciationFile')&&(!validDepreciationHandoff(r.depreciationFile,claim)||!await authenticRecoverabilityHistory(r.depreciationFile.file.recoverabilityReviews)))return fail();
  if(await handoffReportHash(r)!==preview.snapshotSha256)return fail();
  return r;
}
export async function verifyHandoffDownload(response,preview,claim){
  const expected=response.headers.get('x-content-sha256'),id=response.headers.get('x-export-id');
  if(!hash(expected)||response.headers.get('x-snapshot-sha256')!==preview.snapshotSha256||
    !response.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!/^[0-9a-f-]{36}$/i.test(id??''))return fail();
  const bytes=await response.arrayBuffer();
  if(await handoffByteHash(bytes)!==expected)return fail();
  const exported=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(exported.exportId!==id||exported.snapshotSha256!==preview.snapshotSha256)return fail();
  await verifyHandoff(exported,claim);
  return {id,blob:new Blob([bytes],{type:'application/json'})};
}
