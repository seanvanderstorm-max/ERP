import {validStatement} from './carrier-statement-form.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {canonicalReportJson,handoffReportHash} from './retained-report-hash.mjs';
import {validDeadlineFacts,validDeadlineState} from './depreciation-deadline.mjs';
import {validCompletionEvent,validCompletionList,verifyCompletionSources} from './depreciation-completion.mjs';
import {validPacketFacts,validPacketState} from './depreciation-packets.mjs';
import {validPacketReviewFacts,validReadiness,verifyPacketReviewHistory} from './depreciation-packet-review.mjs';
import {validFilingCandidate,validFilingEvent,validFilingList,verifyFilingEvents} from './depreciation-filings.mjs';
import {validDeficiencies,validDeficiencyEvent,verifyDeficiencyHistory} from './depreciation-deficiencies.mjs';
import {validReplyEvent} from './depreciation-replies.mjs';
import {validDecisionEvent,validDecisionState,verifyDecisionEvents} from './depreciation-decisions.mjs';
import {validReceiptMatchEvent,validReceiptMatches,verifyReceiptMatchHistory} from './depreciation-receipt-matches.mjs';
import {validRecoverabilityReviewEvent,validRecoverabilityHistory} from './depreciation-recoverability.mjs';

const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f\d]{64}$/.test(v);
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>0;
const text=v=>typeof v==='string'&&v.trim().length>0;
const scoped=(r,claim)=>r&&r.claimId===claim.id&&r.jobId===claim.jobId&&r.branchId===claim.branchId;
const sourceKeys=['id','revision','sha256','statementDate','sourceReference','recoverableDepreciationCents'];
const sameSource=(a,b)=>a&&b&&sourceKeys.every(k=>a[k]===b[k]);
function validSource(s){
  return s&&id(s.id)&&integer(s.revision)&&hash(s.sha256)&&text(s.sourceReference)&&validDueDate(s.statementDate)&&
    (s.recoverableDepreciationCents===null||cents(s.recoverableDepreciationCents));
}
function validFile(f,claim){
  return scoped(f,claim)&&id(f.fileId)&&validSource(f.statement)&&cents(f.recoverableMaximumCents)&&f.recoverableMaximumCents===f.statement.recoverableDepreciationCents&&
    text(f.openedBy)&&Number.isFinite(Date.parse(f.openedAt));
}
export function validDepreciationReport(r,claim){
  if(!r||r.financialEffect!=='none'||typeof r.canOpen!=='boolean'||r.latestStatement!==null&&!validSource(r.latestStatement))return false;
  if(Object.hasOwn(r,'filingDeadline')&&(!r.filingDeadline||!validDeadlineState(r.filingDeadline)||typeof r.canManageDeadline!=='boolean'||
    (r.file?.filingDeadline?canonicalReportJson(r.file.filingDeadline)!==canonicalReportJson(r.filingDeadline):r.filingDeadline.history.length!==0)))return false;
  if(Object.hasOwn(r,'completionChecklist')&&(!validCompletionList(r.completionChecklist)||typeof r.canManageEvidence!=='boolean'||
    (r.file?.completionChecklist?canonicalReportJson(r.file.completionChecklist)!==canonicalReportJson(r.completionChecklist):r.completionChecklist.items.length!==0)))return false;
  if(Object.hasOwn(r,'requestPackets')&&(!r.requestPackets||!validPacketState(r.requestPackets,r.file)||typeof r.canPreparePacket!=='boolean'||
    (r.file?.requestPackets?canonicalReportJson(r.file.requestPackets)!==canonicalReportJson(r.requestPackets):r.requestPackets.count!==0)))return false;
  if(Object.hasOwn(r,'packetReview')&&!validReadiness(r.packetReview,r.requestPackets?.latest,r.file?.packetReviews,r.completionChecklist))return false;
  if(Object.hasOwn(r,'filings')){
    if(!validFilingList(r.filings)||typeof r.canRecordFiling!=='boolean'||typeof r.canVoidFiling!=='boolean'||!Array.isArray(r.filingCandidates)||
      (r.file?.filings?canonicalReportJson(r.file.filings)!==canonicalReportJson(r.filings):r.filings.items.length!==0))return false;
    const reviews=r.file?.packetReviews?.items??[],filed=new Set(r.filings.items.filter(f=>f.status==='recorded').map(f=>f.packetVersion)),seen=new Set();
    for(const c of r.filingCandidates){
      if(!validFilingCandidate(c)||seen.has(c.packetVersion)||filed.has(c.packetVersion)||!reviews.some(v=>v.packetVersion===c.packetVersion&&v.decision==='accept'&&
        canonicalReportJson(v.packet)===canonicalReportJson(c.packet)&&canonicalReportJson(v.event)===canonicalReportJson(c.review)))return false;
      seen.add(c.packetVersion);
    }
    if(r.canRecordFiling&&!seen.size||r.canVoidFiling&&!filed.size)return false;
  }
  if(Object.hasOwn(r,'deficiencies')){
    if(!validDeficiencies(r.deficiencies,r.filings)||typeof r.canManageDeficiencies!=='boolean'||!Array.isArray(r.voidableFilingIds)||
      (r.file?.deficiencies?canonicalReportJson(r.file.deficiencies)!==canonicalReportJson(r.deficiencies):r.deficiencies.items.length!==0))return false;
    if(Object.hasOwn(r,'carrierDecisions')&&(!validDecisionState(r.carrierDecisions,r.filings)||typeof r.canManageDecisions!=='boolean'||
      (r.file?.carrierDecisions?canonicalReportJson(r.file.carrierDecisions)!==canonicalReportJson(r.carrierDecisions):r.carrierDecisions.items.length!==0)))return false;
    if(Object.hasOwn(r,'receiptMatches')){
      if(!validReceiptMatches(r.receiptMatches,r.carrierDecisions)||typeof r.canManageReceiptMatches!=='boolean'||!Array.isArray(r.voidableDecisionIds)||
        (r.file?.receiptMatches?canonicalReportJson(r.file.receiptMatches)!==canonicalReportJson(r.receiptMatches):r.receiptMatches.items.length!==0))return false;
      const matched=new Set(r.receiptMatches.items.filter(v=>v.status==='recorded').map(v=>v.decisionId));
      const eligible=new Set(r.carrierDecisions.items.filter(v=>v.status==='recorded'&&!matched.has(v.decisionId)).map(v=>v.decisionId));
      if(eligible.size!==r.voidableDecisionIds.length||!r.voidableDecisionIds.every(k=>eligible.delete(k)))return false;
    }
    const blocked=new Set(r.deficiencies.items.filter(d=>d.status!=='voided').map(d=>d.filingId));
    for(const d of r.carrierDecisions?.items??[])if(d.status==='recorded')blocked.add(d.filingId);
    const eligible=new Set(r.filings.items.filter(f=>f.status==='recorded'&&!blocked.has(f.filingId)).map(f=>f.filingId));
    if(r.voidableFilingIds.length!==eligible.size||!r.voidableFilingIds.every(id=>eligible.delete(id)))return false;
    if(Object.hasOwn(r,'replySummary')){
      const v=r.replySummary,items=r.deficiencies.items;
      if(!v||v.awaitingReplyCount!==items.filter(d=>d.status==='open').length||v.awaitingCarrierCount!==items.filter(d=>d.status==='awaiting_carrier').length||v.resolvedCount!==items.filter(d=>d.status==='resolved').length)return false;
    }
  }
  if(r.file===null)return r.revision===0&&r.sha256===null&&(!r.canOpen||Boolean(r.latestStatement));
  return validFile(r.file,claim)&&validRecoverabilityHistory(r.file.recoverabilityReviews,r.file,claim)&&integer(r.revision)&&hash(r.sha256)&&r.canOpen===false&&r.latestStatement&&r.latestStatement.revision>=r.file.statement.revision&&
    (r.latestStatement.revision!==r.file.statement.revision||sameSource(r.latestStatement,r.file.statement));
}
export function validStatementPage(page,before){
  if(!Array.isArray(page?.items)||page.items.length>25)return false;
  let last=before??Infinity;
  for(const item of page.items){if(!validSource(item)||item.revision>=last)return false;last=item.revision;}
  return page.nextBeforeRevision===null||page.items.length>0&&page.nextBeforeRevision===last;
}
export function openDepreciationFile(report,selected){
  if(!report?.canOpen||report.file!==null||!validSource(selected)||selected.recoverableDepreciationCents===null)
    throw Error('Select a carrier statement that states a recoverable depreciation amount.');
  return {action:'open',expectedRevision:0,expectedSha256:null,statementRevision:selected.revision,statementSha256:selected.sha256};
}
export function validDepreciationEvent(e,claim){
  if(!scoped(e,claim)||!id(e.fileId)||!id(e.id)||!integer(e.revision)||!hash(e.sha256)||!text(e.actor)||!Number.isFinite(Date.parse(e.createdAt))||e.financialEffect!=='none')return false;
  if(e.action!=='open')return e.revision>1&&hash(e.previousSha256)&&(validDeadlineFacts(e.action,e.data,e.createdAt)||validCompletionEvent(e)||
    e.action==='prepare_packet'&&validPacketFacts(e.data)||e.action==='review_packet'&&validPacketReviewFacts(e.data)||validFilingEvent(e)||validDeficiencyEvent(e)||validReplyEvent(e)||validDecisionEvent(e)||validReceiptMatchEvent(e)||validRecoverabilityReviewEvent(e));
  return e.fileId===e.id&&e.revision===1&&e.previousSha256===null&&validSource(e.data?.statement)&&
    cents(e.data.recoverableMaximumCents)&&e.data.recoverableMaximumCents===e.data.statement.recoverableDepreciationCents;
}
export function validDepreciationHistory(page,claim,fileId,prior,expected){
  if(!Array.isArray(page?.items)||!page.items.length||page.items.length>25)return false;
  for(const e of page.items){
    if(!validDepreciationEvent(e,claim)||e.fileId!==fileId||e.revision!==prior-1||e.sha256!==expected)return false;
    prior=e.revision;expected=e.previousSha256;
  }
  return prior===1?page.nextBeforeRevision===null:page.nextBeforeRevision===prior;
}
export function validDepreciationHandoff(r,claim){
  const f=r?.file,opening=r?.events?.[0];
  return validFile(f,claim)&&Array.isArray(r.events)&&opening?.action==='open'&&
    r.events.every((e,i)=>validDepreciationEvent(e,claim)&&e.fileId===f.fileId&&e.revision===i+1&&e.previousSha256===(i?r.events[i-1].sha256:null))&&
    sameSource(opening.data.statement,f.statement)&&opening.actor===f.openedBy&&opening.createdAt===f.openedAt&&validDeadlineState(f.filingDeadline,r.events)&&
    verifyCompletionSources(f.completionChecklist,r.events)&&validPacketState(f.requestPackets,f,r.events)&&verifyPacketReviewHistory(f.packetReviews,r.events)&&verifyFilingEvents(f.filings,r.events)&&
    verifyDeficiencyHistory(f.deficiencies,f.filings,r.events)&&verifyDecisionEvents(f.carrierDecisions,f.filings,r.events)&&verifyReceiptMatchHistory(f.receiptMatches,f.carrierDecisions,r.events)&&validRecoverabilityHistory(f.recoverabilityReviews,f,claim,r.events);
}
export async function verifyPinnedStatement(r,file,claim){
  const s=r?.statement;
  if(r?.fileId!==file.fileId||r.financialEffect!=='none'||!scoped(s,claim)||s.sourceKind!=='carrier_statement'||!sameSource(s,file.statement)||
    !validStatement(s)||!integer(r.currentStatementRevision)||r.currentStatementRevision<s.revision)return false;
  const {sha256,...source}=s;
  return await handoffReportHash(source)===sha256;
}
