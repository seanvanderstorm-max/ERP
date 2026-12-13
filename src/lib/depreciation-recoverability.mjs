import {digest,eventPin,money,same,uid,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

const note=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=1000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
const over=(amount,ceiling)=>ceiling===null?null:String(BigInt(amount)>BigInt(ceiling)?BigInt(amount)-BigInt(ceiling):0n);
const source=s=>validPin(s)&&validDueDate(s.statementDate)&&typeof s.sourceReference==='string'&&s.sourceReference.trim()&&(s.recoverableDepreciationCents===null||money(s.recoverableDepreciationCents));
function validFilingSources(row,allIds){
  if(!Array.isArray(row.decisions)||!Array.isArray(row.receiptMatches))return false;
  const approvals=new Map();let approved=0n,denied=0n,matched=0n;
  for(const d of row.decisions){
    if(!validPin(d?.decision)||allIds.has(d.decision.id)||!money(d.approvedCents)||!money(d.deniedCents))return false;
    allIds.add(d.decision.id);approved+=BigInt(d.approvedCents);denied+=BigInt(d.deniedCents);approvals.set(d.decision.id,BigInt(d.approvedCents));
  }
  for(const m of row.receiptMatches){
    if(!validPin(m?.match)||allIds.has(m.match.id)||!approvals.has(m.decisionId)||!money(m.amountCents)||!BigInt(m.amountCents)||
      !['accepted_preparation','externally_recorded'].includes(m.sourceStatus)||approvals.get(m.decisionId)<BigInt(m.amountCents))return false;
    allIds.add(m.match.id);approvals.set(m.decisionId,approvals.get(m.decisionId)-BigInt(m.amountCents));matched+=BigInt(m.amountCents);
  }
  return String(approved)===row.approvedCents&&String(denied)===row.deniedCents&&String(matched)===row.matchedCents;
}
export function validRecoverability(r,file,claim){
  if(!r||!file||!claim||r.format!=='roofus-recoverability-review-v1'||r.financialEffect!=='none'||!digest(r.sha256)||r.claimId!==claim.id||r.jobId!==claim.jobId||r.fileId!==file.fileId||
    !source(r.originalStatement)||!source(r.selectedStatement)||!same(r.originalStatement,file.statement)||r.originalMaximumCents!==file.recoverableMaximumCents||
    r.selectedMaximumCents!==r.selectedStatement.recoverableDepreciationCents||r.originalMaximumCents!==r.originalStatement.recoverableDepreciationCents||
    r.changeCents!==(r.selectedMaximumCents===null?null:String(BigInt(r.selectedMaximumCents)-BigInt(r.originalMaximumCents)))||!Array.isArray(r.filings))return false;
  const seen=new Set(),allIds=new Set();let current=null,matched=0n;
  for(const row of r.filings){
    if(!validPin(row?.filing)||row.filingId!==row.filing.id||!Number.isSafeInteger(row.packetVersion)||row.packetVersion<=0||seen.has(row.packetVersion)||
      !['requestedCents','approvedCents','deniedCents','outstandingCents','matchedCents','remainingApprovedCents'].every(k=>money(row[k]))||
      BigInt(row.approvedCents)+BigInt(row.deniedCents)+BigInt(row.outstandingCents)!==BigInt(row.requestedCents)||
      BigInt(row.matchedCents)+BigInt(row.remainingApprovedCents)!==BigInt(row.approvedCents)||
      row.requestedOverCents!==over(row.requestedCents,r.selectedMaximumCents)||row.approvedOverCents!==over(row.approvedCents,r.selectedMaximumCents)||row.matchedOverCents!==over(row.matchedCents,r.selectedMaximumCents))return false;
    if(allIds.has(row.filingId))return false;
    allIds.add(row.filingId);if(!validFilingSources(row,allIds))return false;
    seen.add(row.packetVersion);matched+=BigInt(row.matchedCents);if(!current||row.packetVersion>current.packetVersion)current=row;
  }
  return same(current,r.current)&&r.distinctMatchedCents===String(matched)&&r.distinctMatchedOverCents===over(r.distinctMatchedCents,r.selectedMaximumCents);
}
export async function authenticRecoverability(r){if(!digest(r?.sha256))return false;const {sha256,...body}=r;return await handoffReportHash(body)===sha256;}
export async function authenticRecoverabilityHistory(state){for(const e of state?.items??[]){if(!await authenticRecoverability(e.report))return false;}return true;}
export function validRecoverabilityReviewEvent(e){
  const d=e?.data;
  return e?.action==='review_recoverability'&&d?.reviewId===e.id&&uid(e.id)&&note(d.note)&&digest(d.report?.sha256)&&d.report.fileId===e.fileId&&
    d.report.jobId===e.jobId&&d.report.claimId===e.claimId&&d.report.selectedStatement?.revision>d.report.originalStatement?.revision;
}
export function validRecoverabilityHistory(state,file,claim,events){
  const records=events?.filter(e=>e.action==='review_recoverability');
  if(!state)return !records?.length;
  if(!Array.isArray(state.items)||!state.items.length||!same(state.latest,state.items.at(-1))||records&&records.length!==state.items.length)return false;
  let last=1;
  for(const [i,entry] of state.items.entries()){
    if(!validPin(entry?.event)||entry.reviewId!==entry.event.id||entry.event.revision<=last||!note(entry.note)||typeof entry.actor!=='string'||!entry.actor.trim()||
      !Number.isFinite(Date.parse(entry.createdAt))||!validRecoverability(entry.report,file,claim)||entry.report.selectedStatement.revision<=file.statement.revision)return false;
    if(records){const e=records[i];if(!validRecoverabilityReviewEvent(e)||!same({...e.data,actor:e.actor,createdAt:e.createdAt,event:eventPin(e)},entry))return false;}
    last=entry.event.revision;
  }
  return true;
}
export function reviewRecoverabilityCommand(state,comparison,content){
  const r=comparison?.report,clean=content.replace(/\r\n/g,'\n').trim();
  if(!comparison?.canReview||!r||state.file.fileId!==r.fileId||!same(state.file.statement,r.originalStatement)||r.selectedStatement.revision<=r.originalStatement.revision)
    throw Error('Choose and compare a carrier statement issued after this file’s original statement.');
  if(!note(clean))throw Error('Enter the review note in up to 1,000 characters.');
  return {action:'review_recoverability',expectedRevision:state.revision,expectedSha256:state.sha256,statementRevision:r.selectedStatement.revision,statementSha256:r.selectedStatement.sha256,reportSha256:r.sha256,note:clean};
}
