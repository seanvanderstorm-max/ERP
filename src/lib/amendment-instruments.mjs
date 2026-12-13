import {amendmentHash,amendmentText,positiveRevision,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {dollarsToCents,signedDollarsToCents} from './supplement-format.mjs';
import {priceSourceKey} from './amendment-pricing.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

const signed=v=>typeof v==='string'&&/^(0|-?[1-9]\d{0,16})$/.test(v);
const unsigned=v=>typeof v==='string'&&/^(0|[1-9]\d{0,16})$/.test(v);
const sources=rows=>Array.isArray(rows)&&rows.every(l=>l&&typeof l.linkId==='string'&&typeof l.code==='string'&&unsigned(l.amountCents)&&l.amountCents!=='0')&&
  new Set(rows.map(priceSourceKey)).size===rows.length;
export function validAuthority(a){
  return Boolean(a&&['original_signature','replacement','rescission'].includes(a.kind)&&typeof a.id==='string'&&positiveRevision(a.revision)&&
    amendmentHash(a.sha256)&&signed(a.netChangeCents)&&typeof a.signerName==='string'&&a.signerName.trim()&&validDueDate(a.signedDate)&&
    validDueDate(a.effectiveDate)&&Number.isFinite(Date.parse(a.verifiedAt))&&validBaseEvidence(a.evidence)&&sources(a.sourceAllocations));
}
export function validInstrumentEvent(event,amendment){
  if(!event||event.amendmentId!==amendment.amendmentId||typeof event.id!=='string'||!positiveRevision(event.revision)||!amendmentHash(event.sha256)||
    !['recorded','verified','returned'].includes(event.status)||!validAuthority(event.priorAuthority)||!['replacement','rescission'].includes(event.changeType)||
    !validBaseEvidence(event.evidence)||event.evidence.sha256===event.priorAuthority.evidence.sha256||
    !signed(event.netChangeCents)||event.deltaCents!==String(BigInt(event.netChangeCents)-BigInt(event.priorAuthority.netChangeCents))||
    !validDueDate(event.signedDate)||!validDueDate(event.effectiveDate)||typeof event.reason!=='string'||!event.reason.trim()||!sources(event.sourceAllocations)||
    typeof event.signerName!=='string'||!event.signerName.trim()||typeof event.actor!=='string'||typeof event.recordedBy!=='string'||
    event.changeType==='rescission'&&(event.netChangeCents!=='0'||event.sourceAllocations.length))return false;
  return event.status==='recorded'?event.actor===event.recordedBy:event.actor!==event.recordedBy&&typeof event.reviewNote==='string'&&Boolean(event.reviewNote.trim());
}
export function validInstrumentReport(r,amendment,before=null){
  if(!r||!Number.isSafeInteger(r.revision)||r.revision<0||(r.revision===0?r.sha256!==null:!amendmentHash(r.sha256))||
    ![r.originalAuthority,r.latestAuthority,r.effectiveAuthority].every(a=>a===null||validAuthority(a))||
    r.originalAuthority!==null&&r.originalAuthority.kind!=='original_signature'||r.pending!==null&&(!validInstrumentEvent(r.pending,amendment)||r.pending.status!=='recorded')||
    !Array.isArray(r.candidates)||!r.candidates.every(c=>typeof c.linkId==='string'&&typeof c.code==='string'&&unsigned(c.sourceCents)&&unsigned(c.availableCents))||
    !Array.isArray(r.items)||r.items.length>25)return false;
  let prior=before??r.revision+1;
  for(const e of r.items){if(!validInstrumentEvent(e,amendment)||e.revision!==prior-1)return false;prior=e.revision;}
  if(!before&&r.revision>0&&r.items[0]?.sha256!==r.sha256)return false;
  return r.nextBeforeRevision===null||r.items.length>0&&r.nextBeforeRevision===prior;
}
export function instrumentCommand(report,draft,now=Date.now()){
  const prior=report.latestAuthority;
  if(report.pending||!prior||draft.priorSha256!==prior.sha256||draft.basis!==report.sha256)throw Error('Refresh and choose the latest verified authority.');
  const signerName=amendmentText(draft.signerName,200,'the later instrument signer'),reason=amendmentText(draft.reason,500,'the instrument reason');
  if(!validDueDate(draft.signedDate)||!validDueDate(draft.effectiveDate)||draft.signedDate<prior.signedDate||draft.effectiveDate<prior.effectiveDate)
    throw Error('The later signing date and effective date must each be on or after the corresponding prior date.');
  if(draft.signedDate>submissionCalendarDate(now,prior.timeZone??'America/Chicago'))throw Error('The observed signing date cannot be later than today.');
  const evidence=signatureEvidence(draft.evidence);
  if(evidence.sha256===prior.evidence.sha256)throw Error('Choose the distinct signed copy of the later instrument.');
  const rescinded=draft.changeType==='rescission';
  if(!rescinded&&draft.changeType!=='replacement')throw Error('Choose a replacement or rescission.');
  const netChangeCents=rescinded?'0':signedDollarsToCents(draft.net.trim());
  const sourceAllocations=[];
  if(!rescinded)for(const c of report.candidates){
    const input=(draft.allocations[priceSourceKey(c)]??'').trim();if(!input)continue;
    const amountCents=dollarsToCents(input);if(amountCents==='0')continue;
    if(BigInt(amountCents)>BigInt(c.availableCents))throw Error('The source allocation exceeds the available amount.');
    sourceAllocations.push({linkId:c.linkId,code:c.code,amountCents});
  }
  return {action:'record',expectedRevision:report.revision,expectedSha256:report.sha256,priorAuthoritySha256:prior.sha256,
    changeType:draft.changeType,signerName,signedDate:draft.signedDate,effectiveDate:draft.effectiveDate,reason,evidence,netChangeCents,sourceAllocations};
}
