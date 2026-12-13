import {amendmentHash,amendmentText,positiveRevision} from './customer-amendments.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

export const presentationChannels={email:'Email',mail:'Mail',in_person:'In person',customer_portal:'Customer portal',other:'Other'};
export const editionPin=e=>Boolean(e&&typeof e.id==='string'&&positiveRevision(e.revision)&&amendmentHash(e.sha256)&&amendmentHash(e.contentSha256));
export const eventPin=e=>Boolean(e&&typeof e.id==='string'&&positiveRevision(e.revision)&&amendmentHash(e.sha256));
export function validReplacement(r){
  return Boolean(r&&typeof r.replacementReason==='string'&&r.replacementReason.trim()&&eventPin(r.replacesPresentation)&&
    (r.replacesDecision===null||eventPin(r.replacesDecision))&&(r.counteroffer===null||eventPin(r.counteroffer)));
}
export function validPresentationReceipt(r,amendmentId){
  return Boolean(r&&r.amendmentId===amendmentId&&typeof r.id==='string'&&positiveRevision(r.revision)&&amendmentHash(r.sha256)&&
    typeof r.editionId==='string'&&positiveRevision(r.editionRevision)&&amendmentHash(r.editionSha256)&&amendmentHash(r.contentSha256)&&
    Object.hasOwn(presentationChannels,r.channel)&&['recipientName','intendedSigner','sourceReference','timeZone','actor'].every(k=>typeof r[k]==='string'&&r[k].trim())&&
    validDueDate(r.presentedDate)&&Number.isFinite(Date.parse(r.createdAt))&&r.decisionStatus==='pending'&&r.financialEffect==='none'&&
    (r.action!=='replace'||validReplacement(r)));
}
export function validPresentationPage(p,amendmentId,before=null){
  if(!p||!Number.isSafeInteger(p.revision)||p.revision<0||
    (p.revision===0?p.sha256!==null||p.latest!==null:!validPresentationReceipt(p.latest,amendmentId)||p.latest.sha256!==p.sha256||p.latest.revision!==p.revision)||
    (p.eligibleEdition!==null&&!editionPin(p.eligibleEdition))||!Array.isArray(p.items)||p.items.length>25)return false;
  if(p.replacementEdition!==undefined&&p.replacementEdition!==null&&!editionPin(p.replacementEdition))return false;
  if(p.decisionRevision!==undefined&&(!Number.isSafeInteger(p.decisionRevision)||p.decisionRevision<0||
    (p.decisionRevision===0?p.decisionSha256!==null:!amendmentHash(p.decisionSha256))))return false;
  let prior=before??p.revision+1;
  for(const item of p.items){if(!validPresentationReceipt(item,amendmentId)||item.revision!==prior-1)return false;prior=item.revision;}
  if(!before&&p.revision>0&&p.items[0]?.sha256!==p.sha256)return false;
  return p.nextBeforeRevision===null||(p.items.length>0&&p.nextBeforeRevision===prior);
}
export function presentationCommand(report,draft,now=Date.now()){
  const replacing=draft.action==='replace',edition=replacing?report.replacementEdition:report.eligibleEdition;
  if(!edition||edition.sha256!==draft.editionSha256||report.sha256!==draft.basis)throw Error('Refresh and choose the currently approved customer-facing edition.');
  const timeZone=draft.timeZone.trim();let today;
  try{today=submissionCalendarDate(now,timeZone);}catch{throw Error('Enter a valid presentation time zone, such as America/Chicago.');}
  if(!validDueDate(draft.presentedDate)||draft.presentedDate>today||!Object.hasOwn(presentationChannels,draft.channel))
    throw Error('Enter the observed channel and a presentation date on or before today in that time zone.');
  const body={expectedRevision:report.revision,expectedSha256:report.sha256,editionRevision:edition.revision,editionSha256:edition.sha256,
    contentSha256:edition.contentSha256,recipientName:amendmentText(draft.recipientName,200,'the recipient name'),
    intendedSigner:amendmentText(draft.intendedSigner,200,'the intended customer signer'),sourceReference:amendmentText(draft.sourceReference,200,'the presentation evidence reference'),
    channel:draft.channel,presentedDate:draft.presentedDate,timeZone};
  if(replacing){
    const signer=v=>v.trim().replace(/\s+/gu,' ').toLowerCase();
    if(!report.latest||draft.decisionRevision!==report.decisionRevision||draft.decisionSha256!==report.decisionSha256)
      throw Error('Refresh before replacing the pending edition or intended signer.');
    if(edition.sha256===report.latest.editionSha256&&signer(body.intendedSigner)===signer(report.latest.intendedSigner))
      throw Error('Choose a new intended signer or a different approved edition for a replacement.');
    Object.assign(body,{action:'replace',replacementReason:amendmentText(draft.replacementReason,500,'the presentation replacement reason'),
      expectedDecisionRevision:report.decisionRevision,expectedDecisionSha256:report.decisionSha256});
  }
  return body;
}
