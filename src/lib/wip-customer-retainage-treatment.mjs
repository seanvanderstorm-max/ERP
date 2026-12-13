import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {signedDollarsToCents} from './supplement-format.mjs';
import {billingsPath,validBillingTotals} from './wip-billing-reconciliation.mjs';
import {forecastText} from './wip-forecast.mjs';
import {validBasePin} from './wip-contract-facts.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {marginHead} from './wip-margin-movement.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const treatmentPath=(j,day)=>billingsPath(j,day)+'/retainage';
export const retainageTreatments={included_in_gross:'Retainage included in gross billings',no_retainage:'Contract provides for no retainage',not_stated:'Contract terms do not state a retainage treatment'};
export const treatmentIssues={contract_silent:'Retainage treatment is absent from the cited contract.',contract_disallows_hold:'The reported billings include a hold under a no-retainage contract.',certificate_difference:'Retainage in the billing register differs from the certificate.'};
const billPin=(p,j,day)=>validPin(p)&&p.apiPath===billingsPath(j,day)+'/revisions/'+p.revision;
export async function validTreatment(e,j,day){
  if(!validPin(e)||e.jobId!==j.id||e.customerId!==j.customerId||e.branchId!==j.branchId||e.cutoff!==day||e.action!=='record_retainage_treatment'||e.financialEffect!=='none'||
    !e.actor||!Number.isFinite(Date.parse(e.createdAt))||(e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||!validBasePin(e.base,j)||!billPin(e.billing,j,day)||
    !Object.hasOwn(retainageTreatments,e.treatment)||!e.locator?.trim()||!e.wording?.trim()||!Array.isArray(e.exceptions)||!e.exceptions.every(i=>Object.hasOwn(treatmentIssues,i)))return false;
  const a=e.amounts,c=e.certificate;
  if(!a||![a.grossBilledCents,a.retainedIncludedCents,a.billedExcludingRetainageCents].every(signedCents)||a.retainageAddedCents!=='0'||String(BigInt(a.grossBilledCents)-BigInt(a.retainedIncludedCents))!==a.billedExcludingRetainageCents)return false;
  if(c===null){if(a.certificateDifferenceCents!==null)return false;}
  else if(!c?.reference?.trim()||!validDueDate(c.date)||c.date>day||!signedCents(c.heldCents)||!validBaseEvidence(c.evidence)||a.certificateDifferenceCents!==String(BigInt(a.retainedIncludedCents)-BigInt(c.heldCents)))return false;
  const expected=[...(e.treatment==='not_stated'?['contract_silent']:[]),...(e.treatment==='no_retainage'&&a.retainedIncludedCents!=='0'?['contract_disallows_hold']:[]),...(c&&a.certificateDifferenceCents!=='0'?['certificate_difference']:[])];
  const {sha256,...body}=e;
  return expected.length===e.exceptions.length&&expected.every(code=>e.exceptions.includes(code))&&await handoffReportHash(body)===sha256;
}
export async function validTreatmentView(r,j,day){
  return marginHead(r,j,day)&&typeof r.canSave==='boolean'&&typeof r.sourceCurrent==='boolean'&&(r.billing===null||billPin(r.billing,j,day))&&(r.base===null||validBasePin(r.base,j))&&
    (r.totals===null||validBillingTotals(r.totals))&&(!r.canSave||!!r.billing&&!!r.base&&!!r.totals)&&(r.latest===null||await validTreatment(r.latest,j,day));
}
export function treatmentCommand(r,d){
  if(!r.canSave||!r.billing||!r.base||!Object.hasOwn(retainageTreatments,d.treatment))throw Error('Choose the treatment stated by the signed contract and the saved billing edition.');
  let certificate=null;
  if(d.compare){
    const heldCents=signedDollarsToCents(d.held.trim());if(heldCents.replace('-','').length>15||!validDueDate(d.date)||d.date>r.cutoff)throw Error('Enter the actual certificate date through the cutoff and its cumulative held amount.');
    certificate={reference:amendmentText(d.reference,200,'the retainage certificate reference'),date:d.date,heldCents,evidence:signatureEvidence(d.evidence)};
  }
  return {action:'record_retainage_treatment',expectedRevision:r.revision,expectedSha256:r.sha256,billingRevision:r.billing.revision,billingSha256:r.billing.sha256,baseRevision:r.base.revision,baseSha256:r.base.sha256,
    treatment:d.treatment,locator:amendmentText(d.locator,200,'the retainage clause location'),wording:forecastText(d.wording,4000,'the contract wording or documented search'),certificate,
    reason:r.revision?amendmentText(d.reason,500,'the retainage treatment correction reason'):null};
}
