import {amendmentHash,amendmentText,positiveRevision,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {editionPin,validPresentationReceipt,validReplacement} from './amendment-presentations.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';
import {signedDollarsToCents} from './supplement-format.mjs';
export const decisionStatusNames={pending:'Pending customer decision',awaiting_verification:'Awaiting independent signature verification',signed:'Signed',
  declined:'Declined',counteroffer_pending:'Counteroffer pending',counter_accepted_awaiting_edition:'Counter terms accepted for a revised edition'};
export const decisionActions={record_signature:'Signature evidence recorded',verify_signature:'Signature evidence verified',return_signature:'Signature evidence returned',
  decline:'Customer declined',counteroffer:'Customer counteroffer',accept_counter_terms:'Counter terms accepted for revision',replace_presentation:'Pending presentation replaced'};
const normalized=s=>s.trim().replace(/\s+/gu,' ').toLowerCase();
const signed=v=>typeof v==='string'&&/^(0|-?[1-9]\d{0,14})$/.test(v);
const immutablePin=p=>Boolean(p&&typeof p.id==='string'&&positiveRevision(p.revision)&&amendmentHash(p.sha256));
export function samePresentedOffer(r,current,first=current?.activeFromPresentationRevision??1){
  return Boolean(r&&current&&r.revision>=first&&r.editionSha256===current.editionSha256&&r.contentSha256===current.contentSha256&&normalized(r.intendedSigner)===normalized(current.intendedSigner));
}
export function validCustomerDecision(event,amendment){
  const status={record_signature:'awaiting_verification',verify_signature:'signed',return_signature:'pending',
    decline:'declined',counteroffer:'counteroffer_pending',accept_counter_terms:'counter_accepted_awaiting_edition',replace_presentation:'pending'};
  if(!event||event.amendmentId!==amendment.amendmentId||event.customerId!==amendment.base.customerId||!Object.hasOwn(status,event.action)||event.decisionStatus!==status[event.action]||
    !positiveRevision(event.revision)||!amendmentHash(event.sha256)||typeof event.id!=='string'||event.financialEffect!=='none'||!editionPin(event.edition)||
    !immutablePin(event.presentation)||typeof event.actor!=='string'||!event.actor||!Number.isFinite(Date.parse(event.createdAt)))return false;
  if(event.action==='replace_presentation')return validReplacement(event);
  if(['decline','counteroffer','accept_counter_terms'].includes(event.action)){
    if(typeof event.respondentName!=='string'||!event.respondentName.trim()||!validDueDate(event.responseDate)||typeof event.sourceReference!=='string'||!event.sourceReference.trim())return false;
    if(event.action==='decline')return true;
    if(typeof event.counterTerms!=='string'||!event.counterTerms.trim()||event.proposedNetCents!==null&&!signed(event.proposedNetCents))return false;
    return event.action==='counteroffer'||immutablePin(event.counteroffer)&&typeof event.acceptanceNote==='string'&&Boolean(event.acceptanceNote.trim());
  }
  if(typeof event.signerName!=='string'||!event.signerName||!validDueDate(event.signedDate)||!validBaseEvidence(event.evidence)||
    typeof event.recordedBy!=='string'||!event.recordedBy)return false;
  return event.action==='record_signature'?event.actor===event.recordedBy&&event.reviewNote===null:
    event.actor!==event.recordedBy&&typeof event.reviewNote==='string'&&Boolean(event.reviewNote.trim());
}
export function validDecisionPage(p,amendment,before=null){
  if(!p||!Number.isSafeInteger(p.revision)||p.revision<0||!Object.hasOwn(decisionStatusNames,p.decisionStatus)||
    (p.currentPresentation!==null&&!validPresentationReceipt(p.currentPresentation,amendment.amendmentId))||
    (p.revision===0?p.sha256!==null||p.latest!==null||p.decisionStatus!=='pending':!validCustomerDecision(p.latest,amendment)||
      p.latest.sha256!==p.sha256||p.latest.revision!==p.revision||p.latest.decisionStatus!==p.decisionStatus)||!Array.isArray(p.items)||p.items.length>25)return false;
  if(p.activeFromPresentationRevision!==undefined&&(p.currentPresentation?
    !positiveRevision(p.activeFromPresentationRevision)||p.activeFromPresentationRevision>p.currentPresentation.revision:p.activeFromPresentationRevision!==null))return false;
  if(p.carrierDeterminations!==undefined&&(!Array.isArray(p.carrierDeterminations)||!p.carrierDeterminations.every(d=>immutablePin(d)&&
    typeof d.submissionId==='string'&&['full_approval','partial_approval','denial'].includes(d.decision)&&
    /^(0|[1-9]\d{0,14})$/.test(d.approvedCents)&&/^(0|[1-9]\d{0,14})$/.test(d.requestedCents)&&
    validDueDate(d.determinationDate)&&typeof d.sourceReference==='string')))return false;
  let prior=before??p.revision+1;
  for(const event of p.items){if(!validCustomerDecision(event,amendment)||event.revision!==prior-1)return false;prior=event.revision;}
  if(!before&&p.revision>0&&p.items[0]?.sha256!==p.sha256)return false;
  return p.nextBeforeRevision===null||p.items.length>0&&p.nextBeforeRevision===prior;
}
export function customerResponseCommand(report,receipt,draft,action,now=Date.now()){
  if(!['decline','counteroffer'].includes(action)||!['pending','counteroffer_pending'].includes(report.decisionStatus)||
    report.sha256!==draft.basis||!samePresentedOffer(receipt,report.currentPresentation,report.activeFromPresentationRevision))throw Error('Choose the currently pending presented edition.');
  const respondentName=amendmentText(draft.respondentName,200,'the respondent name');
  if(normalized(respondentName)!==normalized(receipt.intendedSigner))throw Error('The respondent must match the intended customer signer.');
  if(!validDueDate(draft.responseDate)||draft.responseDate<receipt.presentedDate||draft.responseDate>submissionCalendarDate(now,receipt.timeZone))
    throw Error('Choose a response date from the observed presentation through today.');
  const body={action,expectedRevision:report.revision,expectedSha256:report.sha256,presentationRevision:receipt.revision,presentationSha256:receipt.sha256,
    contentSha256:receipt.contentSha256,respondentName,responseDate:draft.responseDate,sourceReference:amendmentText(draft.sourceReference,200,'the response reference')};
  if(action==='counteroffer'){
    body.counterTerms=amendmentText(draft.counterTerms,1000,'the proposed terms');const amount=draft.proposedNet.trim();
    body.proposedNetCents=null;
    if(amount){
      body.proposedNetCents=signedDollarsToCents(amount);
      if(!signed(body.proposedNetCents))throw Error('The proposed amount exceeds the allowed range.');
    }
  }
  return body;
}
export function observedSignatureCommand(report,receipt,draft,now=Date.now()){
  if(report.decisionStatus!=='pending'||report.sha256!==draft.basis||!samePresentedOffer(receipt,report.currentPresentation,report.activeFromPresentationRevision))
    throw Error('Choose a receipt for the current pending edition and intended signer.');
  const signerName=amendmentText(draft.signerName,200,'the customer signature name');
  if(normalized(signerName)!==normalized(receipt.intendedSigner))throw Error('The customer signature name must match the intended signer on this receipt.');
  if(!validDueDate(draft.signedDate)||draft.signedDate<receipt.presentedDate||draft.signedDate>submissionCalendarDate(now,receipt.timeZone))
    throw Error('Choose a signing date from the actual presentation through today.');
  return {action:'record_signature',expectedRevision:report.revision,expectedSha256:report.sha256,presentationRevision:receipt.revision,
    presentationSha256:receipt.sha256,contentSha256:receipt.contentSha256,signerName,signedDate:draft.signedDate,evidence:signatureEvidence(draft.evidence)};
}
