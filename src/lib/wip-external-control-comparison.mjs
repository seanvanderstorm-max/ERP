import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {forecastText} from './wip-forecast.mjs';
import {marginHead} from './wip-margin-movement.mjs';
import {positionPath} from './wip-contract-position.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {signedDollarsToCents} from './supplement-format.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const controlPath=(j,d)=>positionPath(j,d)+'/control';
export const signConventions={underbilling_positive:'Underbilling is positive',overbilling_positive:'Overbilling is positive'};
const at=(p,path)=>validPin(p)&&p.apiPath===path+'/revisions/'+p.revision;
export function controlAmounts(roof,external,convention){
  if(!signedCents(roof)||!signedCents(external)||!Object.hasOwn(signConventions,convention))return null;
  const normalized=convention==='overbilling_positive'?-BigInt(external):BigInt(external);
  return {roofUsPositionCents:roof,normalizedExternalCents:String(normalized),differenceCents:String(BigInt(roof)-normalized)};
}
export async function validControlEvent(e,j,day){
  if(!validPin(e)||e.jobId!==j.id||e.branchId!==j.branchId||e.customerId!==j.customerId||e.cutoff!==day||e.financialEffect!=='none'||!e.actor||!Number.isFinite(Date.parse(e.createdAt))||
    (e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||!e.reason?.trim()||!at(e.position,positionPath(j,day)))return false;
  const c=e.control;if(!c||!c.sourceSystem?.trim()||!c.accountReference?.trim()||!c.reportReference?.trim()||c.throughDate!==day||!validDueDate(c.reportDate)||c.reportDate<day||c.currency!=='USD'||!validBaseEvidence(c.evidence))return false;
  const a=controlAmounts(e.amounts?.roofUsPositionCents,c.externalCents,c.signConvention);
  if(!a||Object.keys(a).some(k=>e.amounts[k]!==a[k]))return false;
  if(e.action==='record_external_control'){if(e.decision!==null||e.target!==null)return false;}
  else if(e.action!=='review_external_control'||!['accept','return'].includes(e.decision)||!at(e.target,controlPath(j,day))||e.target.revision>=e.revision)return false;
  const {sha256,...body}=e;return await handoffReportHash(body)===sha256;
}
export async function validControlView(r,j,day){
  if(!marginHead(r,j,day)||!['canRecord','canReview','canAccept'].every(k=>typeof r[k]==='boolean')||
    (r.position===null?r.positionCents!==null||r.canRecord:!at(r.position,positionPath(j,day))||!signedCents(r.positionCents)))return false;
  for(const e of [r.latest,r.accepted,r.pending])if(e&&(!await validControlEvent(e,j,day)||e.revision>r.revision))return false;
  return (!r.accepted||r.accepted.decision==='accept')&&(!r.pending||r.pending.action==='record_external_control')&&(!r.latest||r.latest.sha256===r.sha256&&r.latest.revision===r.revision);
}
export function controlCommand(r,d,mode,today){
  const head={expectedRevision:r.revision,expectedSha256:r.sha256,reason:forecastText(d.reason,1000,'the source or review reason')};
  if(mode!=='record'){
    if(!r.pending||!r.canReview||!['accept','return'].includes(mode)||mode==='accept'&&!r.canAccept)throw Error('Choose an external control available for independent review.');
    return {action:'review_external_control',...head,targetId:r.pending.id,targetSha256:r.pending.sha256,decision:mode};
  }
  const externalCents=signedDollarsToCents(d.amount.trim());
  if(!r.position||!r.canRecord||d.throughDate!==r.cutoff||!validDueDate(d.reportDate)||d.reportDate<d.throughDate||d.reportDate>today||!Object.hasOwn(signConventions,d.signConvention)||externalCents.replace('-','').length>15)
    throw Error('Use the signed source amount, its stated sign convention, and a report through this cutoff dated no later than today.');
  return {action:'record_external_control',...head,positionRevision:r.position.revision,positionSha256:r.position.sha256,sourceSystem:amendmentText(d.sourceSystem,100,'the accounting source system'),
    accountReference:amendmentText(d.accountReference,160,'the accounting file or account'),reportReference:amendmentText(d.reportReference,200,'the control report reference'),
    throughDate:d.throughDate,reportDate:d.reportDate,currency:'USD',signConvention:d.signConvention,externalCents,evidence:signatureEvidence(d.evidence)};
}
