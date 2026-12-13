import {validDueDate} from './claim-worksheet-questions.mjs';
const text=v=>typeof v==='string'&&Boolean(v.trim())&&!/\p{Cc}/u.test(v);
const id=v=>typeof v==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pin=p=>p&&id(p.id)&&Number.isSafeInteger(p.revision)&&p.revision>0&&digest(p.sha256);
const timestamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const dateOrUnknown=v=>v===null||validDueDate(v);
const sourceFacts=d=>Boolean(d&&id(d.payeeId)&&text(d.payeeName)&&(d.payeeReference===null||text(d.payeeReference))&&text(d.instructionSource)&&dateOrUnknown(d.instructionDate));
const withdrawalFacts=d=>Boolean(d&&text(d.reason)&&text(d.sourceReference)&&dateOrUnknown(d.instructionDate));
const sameName=(a,b)=>a.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase()===b.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
export const validCollectionEvidence=v=>Boolean(v&&(v.kind==='external_reference'?text(v.reference)&&(v.sha256===null||digest(v.sha256)):
  v.kind==='job_document'&&id(v.documentId)&&id(v.versionId)&&digest(v.sha256)));
const signedFacts=d=>Boolean(d&&id(d.payeeId)&&digest(d.requirementSha256)&&text(d.signerName)&&(d.signerCapacity===null||text(d.signerCapacity))&&validDueDate(d.endorsementDate)&&validCollectionEvidence(d.evidence));
const retractionFacts=d=>Boolean(d&&id(d.payeeId)&&digest(d.endorsementSha256)&&text(d.reason)&&text(d.sourceReference));

export function validEndorsementEvent(e){
  if(!e?.data)return false;
  if(e.action==='require_endorsement')return sourceFacts(e.data)&&e.data.payeeId===e.id;
  if(e.action==='record_endorsement')return signedFacts(e.data);
  if(e.action==='retract_endorsement')return retractionFacts(e.data);
  return e.action==='withdraw_endorsement_requirement'&&id(e.data.payeeId)&&withdrawalFacts(e.data);
}
export function validEndorsements(r){
  if(!Array.isArray(r?.items)||!Number.isSafeInteger(r.outstandingCount))return false;
  const seen=new Set();let outstanding=0;
  for(const item of r.items){
    if(!sourceFacts(item)||!text(item.requiredBy)||!timestamp(item.requiredAt)||!pin(item.requirement)||item.payeeId!==item.requirement.id||seen.has(item.payeeId))return false;
    seen.add(item.payeeId);
    const t=item.lastRetraction;
    if(t&&(!retractionFacts(t)||t.payeeId!==item.payeeId||!timestamp(t.createdAt)||!text(t.actor)||!pin(t.event)))return false;
    const s=item.endorsement;
    if(item.status==='endorsed'){
      if(!signedFacts(s)||s.payeeId!==item.payeeId||s.requirementSha256!==item.requirement.sha256||!pin(s.event)||
        s.event.revision<=item.requirement.revision||!timestamp(s.createdAt)||!text(s.actor)||!sameName(s.signerName,item.payeeName)&&s.signerCapacity===null||
        item.withdrawal!==null)return false;
      continue;
    }
    if(s)return false;
    if(item.status==='outstanding'&&item.withdrawal===null){outstanding++;continue;}
    const w=item.withdrawal;
    if(item.status!=='withdrawn'||!withdrawalFacts(w)||!pin(w.event)||w.event.revision<=item.requirement.revision||!text(w.actor)||!timestamp(w.createdAt))return false;
  }
  return r.outstandingCount===outstanding;
}
export const collectionText=(raw,max,label)=>{
  const v=raw.trim();if(!text(v)||v.length>max)throw Error('Enter '+label+' in 1 to '+max+' characters on one line.');
  return v;
};
const clean=collectionText;
export function collectionEvidence(entered){
  const retained=entered.kind==='external_reference'?{kind:entered.kind,reference:clean(entered.reference,200,'the evidence reference'),sha256:entered.sha256?.trim().toLowerCase()||null}:entered;
  if(!validCollectionEvidence(retained))throw Error('Choose a verified job document version or supply a valid external evidence reference and optional SHA-256.');
  return retained;
}
function instructionDate(raw,today){
  if(!raw)return null;
  if(!validDueDate(raw)||raw>today)throw Error('Choose an instruction date through today.');
  return raw;
}
export function endorsementCommand(report,form,today){
  if(!report.case||!report.canManageEndorsements)throw Error('Reopen this case to review access to endorsements.');
  const head={expectedRevision:report.revision,expectedSha256:report.sha256};
  if(form.payeeId){
    const target=report.endorsements.items.find(e=>e.payeeId===form.payeeId);
    if(target?.status!=='outstanding')throw Error('The selected endorsement is no longer outstanding. Review the current requirements.');
    return {action:'withdraw_endorsement_requirement',...head,payeeId:form.payeeId,reason:clean(form.reason,500,'the withdrawal reason'),
      sourceReference:clean(form.sourceReference,200,'the withdrawal source reference'),instructionDate:instructionDate(form.instructionDate,today)};
  }
  return {action:'require_endorsement',...head,payeeName:clean(form.payeeName,200,'the named payee'),
    payeeReference:form.payeeReference.trim()?clean(form.payeeReference,100,'the payee reference'):null,
    instructionSource:clean(form.instructionSource,200,'the lender instruction source'),instructionDate:instructionDate(form.instructionDate,today)};
}
export function endorsementEvidenceCommand(report,item,form,today){
  if(!report.canManageEndorsements||!report.case)throw Error('Reopen the case to review endorsement access.');
  const head={expectedRevision:report.revision,expectedSha256:report.sha256,payeeId:item.payeeId};
  if(form.retract){
    if(item.status!=='endorsed'||!item.endorsement)throw Error('Review the current endorsement before retracting it.');
    return {...head,action:'retract_endorsement',endorsementSha256:item.endorsement.event.sha256,
      reason:clean(form.reason,500,'the retraction reason'),sourceReference:clean(form.sourceReference,200,'the retraction source reference')};
  }
  if(item.status!=='outstanding')throw Error('Choose an outstanding named payee.');
  const signerName=clean(form.signerName,200,'the actual signer'),signerCapacity=form.signerCapacity.trim()?clean(form.signerCapacity,200,'the signer capacity'):null;
  if(!sameName(signerName,item.payeeName)&&!signerCapacity)throw Error('Enter the capacity of the person signing for this payee.');
  if(!validDueDate(form.endorsementDate)||form.endorsementDate<report.case.heldCheck.checkDate||form.endorsementDate>today)throw Error('Use an endorsement date from the check date through today.');
  const retained=collectionEvidence(form.evidence);
  return {...head,action:'record_endorsement',requirementSha256:item.requirement.sha256,signerName,signerCapacity,endorsementDate:form.endorsementDate,evidence:retained};
}
