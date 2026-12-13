import {sameRowLocation,validRowLocation} from './claim-roof-location.mjs';
import {scopeReviewReasons,validReviewReasons} from './claim-scope-discrepancies.mjs';
import {differentEditionFields} from './claim-estimate-editions.mjs';

export const dispositions={pursue_supplement:'Pursue supplement',accept_difference:'Accept difference',needs_clarification:'Needs clarification'};
export const worksheetStatuses={prepared:'Prepared',approved:'Approved',returned:'Returned for correction'};
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const unsigned=v=>typeof v==='string'&&/^(0|[1-9]\d{0,17})$/.test(v);
export const eligibleLines=(lines,sourceFacts=false)=>lines.filter(l=>sourceFacts?scopeReviewReasons(l).length>0:l.status!=='matched'||l.differenceCents!=='0');
export const sameVarianceSources=(a,b)=>Boolean(a?.carrier&&b?.carrier&&a?.contractor&&b?.contractor&&
  a.carrier.sha256===b.carrier.sha256&&a.contractor.sha256===b.contractor.sha256);

function validSource(v){
  return v&&hash(v.sha256)&&Number.isSafeInteger(v.revision)&&v.revision>0&&typeof v.sourceReference==='string';
}
export function validLineSide(v,row){
  return v===null||Boolean(v&&sameRowLocation(row,v)&&typeof v.description==='string'&&unsigned(v.amountCents));
}
export function validWorksheetEvent(e,claim){
  if(!e||e.claimId!==claim.id||e.jobId!==claim.jobId||e.branchId!==claim.branchId||!hash(e.sha256)||
    !Number.isSafeInteger(e.revision)||e.revision<1||!(e.revision===1?e.previousSha256===null:hash(e.previousSha256))||
    !Object.hasOwn(worksheetStatuses,e.status)||typeof e.actor!=='string'||!e.actor||typeof e.preparedBy!=='string'||!e.preparedBy||
    (e.status==='prepared'?e.actor!==e.preparedBy:e.actor===e.preparedBy)||!validSource(e.carrier)||!validSource(e.contractor)||
    (e.status==='returned'?(typeof e.returnReason!=='string'||!e.returnReason.trim()||e.returnReason.trim()!==e.returnReason||
      e.returnReason.length>500||/\p{Cc}/u.test(e.returnReason)):e.returnReason!==undefined)||
    !unsigned(e.carrierSubtotalCents)||!unsigned(e.contractorSubtotalCents)||e.differenceCents!==String(BigInt(e.contractorSubtotalCents)-BigInt(e.carrierSubtotalCents))||
    (e.reviewScope!==undefined&&e.reviewScope!=='source_facts')||!Array.isArray(e.lines)||e.lines.length>400)return false;
  if(e.carryForward!==undefined&&!validCarryPin(e.carryForward,e.revision,e.lines))return false;
  const seen=new Set();
  for(const l of e.lines){
    if(!validRowLocation(l)||seen.has(l.code)||!Object.hasOwn(dispositions,l.disposition)||typeof l.note!=='string'||
      !l.note.trim()||l.note.length>500||!l.carrier&&!l.contractor||!validLineSide(l.carrier,l)||!validLineSide(l.contractor,l))return false;
    seen.add(l.code);
    if(l.status!==(l.carrier?(l.contractor?'matched':'carrier_only'):'contractor_only')||
      l.differenceCents!==String(BigInt(l.contractor?.amountCents??0)-BigInt(l.carrier?.amountCents??0))||
      (e.reviewScope==='source_facts'?(!validReviewReasons(l,true)||!l.reviewReasons.length):l.status==='matched'&&l.differenceCents==='0'))return false;
  }
  return e.lines.reduce((sum,l)=>sum+BigInt(l.differenceCents),0n)===BigInt(e.differenceCents);
}
export function worksheetDraft(comparison,worksheet,previous,sourceFacts=previous?.reviewScope==='source_facts'){
  const lines=eligibleLines(comparison.lines,sourceFacts);
  return {carrier:comparison.carrier,contractor:comparison.contractor,revision:worksheet.revision,sha256:worksheet.latest?.sha256??null,
    ...(sourceFacts?{reviewScope:'source_facts'}:{}),
    lines:lines.map(line=>{
      const keepDraft=previous&&previous.status!=='approved'&&sameVarianceSources(previous,comparison);
      const prior=keepDraft&&previous.lines.find(l=>l.code===line.code&&['carrier','contractor'].every(side=>{
        const a=l[side],b=line[side];
        return a===null&&b===null||a&&b&&!differentEditionFields(a,b).length;
      }));
      const old=prior&&(previous.carryManual?.find(saved=>saved.code===line.code)??prior);
      return {...line,disposition:old?.disposition??'',note:old?.note??''};
    })};
}

function validCarryPin(pin,currentRevision,lines){
  return Boolean(pin&&Number.isSafeInteger(pin.worksheetRevision)&&pin.worksheetRevision>0&&pin.worksheetRevision<currentRevision&&
    hash(pin.worksheetSha256)&&Array.isArray(pin.codes)&&pin.codes.length>0&&new Set(pin.codes).size===pin.codes.length&&
    pin.codes.every(code=>lines.some(line=>line.code===code)));
}
export function validCarryReport(report,draft){
  if(!report||report.carrierSha256!==draft.carrier.sha256||report.contractorSha256!==draft.contractor.sha256||
    !Array.isArray(report.eligible)||!Array.isArray(report.unavailable))return false;
  if(report.approved===null)return report.eligible.length===0&&report.unavailable.length===0;
  const approved=report.approved;
  if(!approved||typeof approved.id!=='string'||!Number.isSafeInteger(approved.revision)||approved.revision<1||
    approved.revision>draft.revision||!hash(approved.sha256))return false;
  const codes=[...report.eligible,...report.unavailable].map(line=>line?.code);
  return codes.every(code=>typeof code==='string'&&Boolean(code))&&new Set(codes).size===codes.length&&
    report.eligible.every(l=>draft.lines.some(line=>line.code===l.code)&&Object.hasOwn(dispositions,l.disposition)&&
      typeof l.note==='string'&&Boolean(l.note.trim())&&l.note.length<=500)&&
    report.unavailable.every(l=>['source_changed','not_in_review'].includes(l.reason));
}
export function toggleCarriedDecision(draft,code,selected){
  const option=draft.carryOptions?.eligible.find(line=>line.code===code),line=draft.lines.find(l=>l.code===code);
  if(!option||!line)throw Error('Choose an eligible approved decision.');
  const manual=draft.carryManual??[],saved=manual.find(l=>l.code===code);
  if(Boolean(saved)===selected)return draft;
  const words=selected?option:saved;
  return {...draft,carryManual:selected?[...manual,{code,disposition:line.disposition,note:line.note}]:manual.filter(l=>l.code!==code),
    lines:draft.lines.map(l=>l.code===code?{...l,disposition:words.disposition,note:words.note}:l)};
}
export function carriedDecisionRequest(draft){
  const codes=(draft.carryManual??[]).map(line=>line.code).sort();
  if(!codes.length)return {};
  if(!validCarryReport(draft.carryOptions,draft))throw Error('Refresh the prior approved decisions.');
  const approved=draft.carryOptions.approved;
  if(!approved||!codes.every(code=>{
    const chosen=draft.lines.find(l=>l.code===code),prior=draft.carryOptions.eligible.find(l=>l.code===code);
    return chosen&&prior&&chosen.disposition===prior.disposition&&chosen.note===prior.note;
  }))throw Error('A carried decision differs from the approved wording.');
  return {carryForward:{worksheetRevision:approved.revision,worksheetSha256:approved.sha256,codes}};
}
