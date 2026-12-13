import {localCalendarDay} from './workspace-overview.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {validPricing,validAcceptedCounter} from './amendment-pricing.mjs';
export const amendmentHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const positiveRevision=v=>Number.isSafeInteger(v)&&v>0;
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
export const amendmentStatusNames={draft:'Draft',approved_for_presentation:'Approved for presentation',returned:'Returned for correction'};
export function validPresentationReview(event){
  if(event.status==='draft')return event.review==null;
  const r=event.review,decision=event.status==='approved_for_presentation'?'approve':event.status==='returned'?'return':null;
  return Boolean(decision&&r&&event.action==='review'&&r.decision===decision&&event.pricing&&positiveRevision(r.reviewedRevision)&&
    r.reviewedRevision===event.revision-1&&amendmentHash(r.reviewedSha256)&&r.reviewedSha256===event.previousSha256&&
    typeof event.preparedBy==='string'&&event.preparedBy&&r.reviewedBy===event.actor&&r.reviewedBy!==event.preparedBy&&
    Number.isFinite(Date.parse(r.reviewedAt))&&typeof r.note==='string'&&r.note.trim()&&r.note.length<=500);
}
export function amendmentReviewCommand(event,subject,action,note){
  if(!['approve','return'].includes(action)||event.status!=='draft'||!event.pricing||!event.preparedBy||event.preparedBy===subject)
    throw Error('Choose a priced draft prepared by another staff member.');
  return {action,expectedRevision:event.revision,expectedSha256:event.sha256,note:amendmentText(note,500,'the amendment review note')};
}
export function amendmentText(v,max,label){
  if(typeof v!=='string'||!v.trim()||v.trim().length>max||/\p{Cc}/u.test(v))throw Error('Enter '+label+' in one line, up to '+max+' characters.');
  return v.trim();
}
export function validBaseEvidence(e){
  return Boolean(e&&amendmentHash(e.sha256)&&(e.kind==='external_reference'&&typeof e.reference==='string'&&e.reference.trim()||
    e.kind==='job_document'&&typeof e.documentId==='string'&&typeof e.versionId==='string'));
}
export function signatureEvidence(value){
  let evidence=value;
  if(evidence?.kind==='external_reference')evidence={kind:evidence.kind,reference:amendmentText(evidence.reference,200,'the external evidence reference'),sha256:evidence.sha256.trim().toLowerCase()};
  if(!validBaseEvidence(evidence))throw Error('Choose the signed job document version or enter the external evidence reference and its SHA-256.');
  return evidence;
}
export function validAmendmentBase(base,jobId,customerId){
  return Boolean(base&&typeof base.id==='string'&&positiveRevision(base.revision)&&amendmentHash(base.sha256)&&base.jobId===jobId&&base.customerId===customerId&&
    base.provenance==='observed_external_signature'&&['recorded','verified','returned'].includes(base.status)&&validBaseEvidence(base.evidence)&&
    validDueDate(base.signedDate)&&cents(base.originalAmountCents)&&['contractReference','convertedJobReference','signer','recordedBy','actor'].every(k=>typeof base[k]==='string'&&base[k].trim())&&
    (base.status==='recorded'?base.actor===base.recordedBy:base.actor!==base.recordedBy&&typeof base.reviewNote==='string'&&base.reviewNote.trim()));
}
export function validAmendmentEdition(e){
  return Boolean(e&&typeof e.id==='string'&&typeof e.supplementId==='string'&&positiveRevision(e.revision)&&amendmentHash(e.sha256)&&amendmentHash(e.sourceSha256)&&
    typeof e.title==='string'&&cents(e.requestedCents));
}
export function validAmendment(e,claim,customerId){
  return Boolean(e&&typeof e.id==='string'&&typeof e.amendmentId==='string'&&positiveRevision(e.revision)&&amendmentHash(e.sha256)&&
    Object.hasOwn(amendmentStatusNames,e.status)&&validPresentationReview(e)&&e.claimId===claim.id&&e.jobId===claim.jobId&&e.financialEffect==='none'&&typeof e.title==='string'&&typeof e.description==='string'&&
    validAmendmentBase(e.base,claim.jobId,customerId)&&e.base.status==='verified'&&validAmendmentEdition(e.supplementEdition)&&
    (e.pricing===undefined||validPricing(e.pricing))&&(e.acceptedCounter==null||validAcceptedCounter(e.acceptedCounter)));
}
export function recordBaseCommand(report,draft,today=localCalendarDay()){
  const originalAmountCents=dollarsToCents(draft.amount.trim());
  if(!cents(originalAmountCents)||!validDueDate(draft.signedDate)||draft.signedDate>today)throw Error('Check the original contract amount and signing date.');
  const evidence=signatureEvidence(draft.evidence);
  return {action:'record',expectedRevision:report.base?.revision??0,expectedSha256:report.base?.sha256??null,customerId:report.job.customerId,
    contractReference:amendmentText(draft.contractReference,200,'the contract reference'),
    convertedJobReference:amendmentText(draft.convertedJobReference,200,'the converted job reference'),signer:amendmentText(draft.signer,200,'the customer signer'),
    signedDate:draft.signedDate,originalAmountCents,evidence};
}
export function amendDraftCommand(base,edition,draft){
  if(base?.status!=='verified'||!validAmendmentEdition(edition))throw Error('Choose a verified signed base and a saved supplement edition.');
  return {baseRevision:base.revision,baseSha256:base.sha256,supplementId:edition.supplementId,editionRevision:edition.revision,editionSha256:edition.sha256,
    title:amendmentText(draft.title,200,'the amendment title'),description:amendmentText(draft.description,1000,'the amendment description')};
}
