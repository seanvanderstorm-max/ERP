import {validEndorsementEvent,validEndorsements} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
import {validChecklistChange,validLenderChecklist,verifyChecklistSource} from './mortgage-lender-checklist.mjs';
import {validPacketChange,validPacketList,verifyPacketSource} from './mortgage-lender-packets.mjs';
import {validDocumentIssueEvent} from './mortgage-document-issues.mjs';
import {validCustodyChange,validCustodyState,verifyCustodySource} from './mortgage-custody.mjs';
import {validDrawChange,validDrawState,verifyDrawSources} from './mortgage-draws.mjs';
import {validInspectionChange,validInspectionState,verifyInspectionSources} from './mortgage-inspections.mjs';
import {validOutcomeChange,verifyOutcomeSources} from './mortgage-inspection-outcomes.mjs';
import {validMatchBalances,validMatchChange,verifyMatchSources} from './mortgage-release-matches.mjs';
import {validInstrumentChange,validInstrumentStatus,verifyInstrumentHistory} from './check-instrument-status.mjs';
import {checkSourcePin as checkedAmount} from './held-check-returns.mjs';
const id=v=>typeof v==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const revision=v=>Number.isSafeInteger(v)&&v>0;
export function validMortgageCase(c,claim){
  return Boolean(c&&id(c.caseId)&&c.claimId===claim.id&&c.jobId===claim.jobId&&c.branchId===claim.branchId&&[c.payerName,c.payerSourceReference,c.openedBy].every(text)&&
    Number.isFinite(Date.parse(c.openedAt))&&checkedAmount(c.heldCheck)&&c.heldCheck.checkId===c.caseId&&
    (c.heldCheck.remainingCents!=='0'?c.purpose===undefined:c.purpose==='reconcile_prior_release'&&c.heldCheck.releasedCents!=='0'));
}
export function validMortgageReport(r,claim,check){
  const current=r?.currentCheck;
  if(!r||r.financialEffect!=='none'||typeof r.canOpen!=='boolean'||!checkedAmount(current)||current.checkId!==check.checkId||
    current.revision<check.revision||current.revision===check.revision&&current.sha256!==check.sha256)return false;
  if(Object.hasOwn(r,'endorsements')&&(!validEndorsements(r.endorsements)||typeof r.canManageEndorsements!=='boolean'||
    (r.case?.endorsements?canonicalReportJson(r.case.endorsements)!==canonicalReportJson(r.endorsements):r.endorsements.items.length>0)))return false;
  if(Object.hasOwn(r,'documentChecklist')&&(!validLenderChecklist(r.documentChecklist)||typeof r.canManageChecklist!=='boolean'||
    (r.case?.documentChecklist?canonicalReportJson(r.case.documentChecklist)!==canonicalReportJson(r.documentChecklist):r.documentChecklist.items.length>0)))return false;
  if(Object.hasOwn(r,'packets')&&(!validPacketList(r.packets)||typeof r.canDeliverPacket!=='boolean'||typeof r.canVoidPacketObservation!=='boolean'||
    (r.case?.packets?canonicalReportJson(r.case.packets)!==canonicalReportJson(r.packets):r.packets.count>0)))return false;
  if(Object.hasOwn(r,'packetsWithDocumentIssues')){
    const cited=new Set(r.documentChecklist?.items.flatMap(item=>(item.issues??[]).map(i=>i.packet?.id).filter(Boolean)));
    if(!Array.isArray(r.packetsWithDocumentIssues)||r.packetsWithDocumentIssues.length!==cited.size||
      !r.packetsWithDocumentIssues.every(id=>cited.delete(id)))return false;
  }
  if(Object.hasOwn(r,'custody')&&(!validCustodyState(r.custody)||typeof r.canManageCustody!=='boolean'||
    (r.case?.custody?canonicalReportJson(r.case.custody)!==canonicalReportJson(r.custody):r.custody.items.length>0)))return false;
  if(Object.hasOwn(r,'draws')&&(!validDrawState(r.draws)||typeof r.canManageDraws!=='boolean'||
    (r.case?.draws?canonicalReportJson(r.case.draws)!==canonicalReportJson(r.draws):r.draws.count>0)))return false;
  if(Object.hasOwn(r,'inspections')&&(!r.draws||!validInspectionState(r.inspections,r.draws)||typeof r.canManageInspections!=='boolean'||
    (r.case?.inspections?canonicalReportJson(r.case.inspections)!==canonicalReportJson(r.inspections):r.inspections.count>0)))return false;
  if(Object.hasOwn(r,'drawMatches')&&(!r.draws||!validMatchBalances(r.drawMatches,r.draws,check.checkId)||typeof r.canManageDrawMatches!=='boolean'||
    (r.case?.drawMatches?canonicalReportJson(r.case.drawMatches)!==canonicalReportJson(r.drawMatches):r.drawMatches.count>0)))return false;
  if(Object.hasOwn(r,'instrumentStatus')&&(!validInstrumentStatus(r.instrumentStatus,current)||typeof r.canManageInstrument!=='boolean'))return false;
  if(r.canOpenForReconciliation!==undefined&&(typeof r.canOpenForReconciliation!=='boolean'||r.canOpenForReconciliation&&
    (r.case!==null||r.canOpen||current.remainingCents!=='0'||current.releasedCents==='0')))return false;
  if(r.case===null)return r.revision===0&&r.sha256===null&&r.caseId===null&&(!r.canOpen||current.remainingCents!=='0');
  if(!validMortgageCase(r.case,claim)||r.caseId!==check.checkId||r.case.caseId!==r.caseId||!revision(r.revision)||!sha(r.sha256)||r.canOpen)return false;
  const pin=r.case.heldCheck;
  return pin.revision<=current.revision&&(pin.revision!==current.revision||pin.sha256===current.sha256)&&
    ['checkId','kind','checkReference','holder','checkDate','sourceReference','faceCents'].every(k=>pin[k]===current[k])&&BigInt(pin.releasedCents)<=BigInt(current.releasedCents);
}
export function openMortgageCommand(report,form){
  if(!(report?.canOpen||report?.canOpenForReconciliation)||report.case!==null)throw Error('Refresh the selected check to review its current eligibility.');
  const clean=(s,label)=>{const v=s.trim();if(!v||v.length>200||/\p{Cc}/u.test(v))throw Error('Enter '+label+' in 1 to 200 characters on one line.');return v;};
  return {action:'open',expectedRevision:0,expectedSha256:null,checkRevision:report.currentCheck.revision,checkSha256:report.currentCheck.sha256,
    payerName:clean(form.payerName,'the payer named on the check'),payerSourceReference:clean(form.payerSourceReference,'the payer source reference'),
    ...(report.canOpenForReconciliation?{purpose:'reconcile_prior_release'}:{})};
}
export function validMortgageOpening(e,claim,checkId){
  const d=e?.data;if(!e||e.action!=='open'||e.revision!==1||e.previousSha256!==null||!id(e.id)||!sha(e.sha256)||e.financialEffect!=='none'||e.caseId!==checkId)return false;
  return validMortgageCase({...d,caseId:e.caseId,jobId:e.jobId,claimId:e.claimId,branchId:e.branchId,openedAt:e.createdAt,openedBy:e.actor},claim);
}
export function validMortgagePage(page,claim,afterId=null){
  if(!Array.isArray(page?.items)||page.items.length>25)return false;
  let prior=afterId;
  for(const item of page.items){if(!validMortgageCase(item,claim)||prior&&item.caseId<=prior)return false;prior=item.caseId;}
  return page.nextAfterId===null||page.items.length>0&&page.nextAfterId===prior;
}
export function validMortgageChange(e,claim,checkId){
  if(e?.action==='open')return validMortgageOpening(e,claim,checkId);
  return e&&e.caseId===checkId&&e.claimId===claim.id&&e.jobId===claim.jobId&&e.branchId===claim.branchId&&
    id(e.id)&&revision(e.revision)&&e.revision>1&&sha(e.previousSha256)&&sha(e.sha256)&&text(e.actor)&&Number.isFinite(Date.parse(e.createdAt))&&
    e.financialEffect==='none'&&(validEndorsementEvent(e)||validChecklistChange(e)||validPacketChange(e)||validDocumentIssueEvent(e)||validCustodyChange(e)||validDrawChange(e)||validInspectionChange(e)||validOutcomeChange(e)||validMatchChange(e)||validInstrumentChange(e));
}
export function validMortgageHistory(page,claim,checkId,priorRevision,expectedSha256){
  if(!Array.isArray(page?.items)||!page.items.length||page.items.length>25)return false;
  let previous=priorRevision,expected=expectedSha256;
  for(const e of page.items){
    if(!validMortgageChange(e,claim,checkId)||e.revision!==previous-1||e.sha256!==expected)return false;
    previous=e.revision;expected=e.previousSha256;
  }
  return previous===1?page.nextBeforeRevision===null:page.nextBeforeRevision===previous;
}
export function validMortgageHandoff(items,claim,heldChecks){
  if(!Array.isArray(items))return false;
  const checks=new Map(heldChecks.map(check=>[check.checkId,check])),seen=new Set();
  for(const item of items){
    const c=item?.case,check=checks.get(c?.caseId);
    if(!check||seen.has(c.caseId)||!Array.isArray(item.events)||!item.events.length)return false;
    seen.add(c.caseId);
    const latest=item.events.at(-1),opening=item.events[0],endorsements=c.endorsements;
    if(!validMortgageReport({case:c,caseId:c.caseId,revision:latest.revision,sha256:latest.sha256,canOpen:false,financialEffect:'none',currentCheck:item.currentCheck},claim,check)||
      item.currentCheck.sha256!==check.sha256||!item.events.every((e,i)=>validMortgageChange(e,claim,c.caseId)&&e.revision===i+1&&e.previousSha256===(i?item.events[i-1].sha256:null))||
      c.payerName!==opening.data.payerName||c.payerSourceReference!==opening.data.payerSourceReference||c.purpose!==opening.data.purpose||canonicalReportJson(c.heldCheck)!==canonicalReportJson(opening.data.heldCheck))return false;
    if(!verifyChecklistSource(c.documentChecklist,item.events)||!verifyPacketSource(c.packets,item.events)||!verifyCustodySource(c.custody,item.events,c.heldCheck.checkDate))return false;
    if(!verifyDrawSources(c.draws,item.events,Boolean(c.drawMatches))||!verifyInspectionSources(c.inspections,item.events,c.draws)||!verifyOutcomeSources(c.inspections,item.events)||
      !verifyMatchSources(c.drawMatches,c.draws,item.events,c.caseId))return false;
    if(item.instrumentStatus?!verifyInstrumentHistory(c.instrumentHistory,item.instrumentStatus,item.currentCheck,item.events):
      c.instrumentHistory||item.events.some(validInstrumentChange))return false;
    const requirements=item.events.filter(e=>e.action==='require_endorsement');
    if(!endorsements){if(requirements.length)return false;continue;}
    if(!validEndorsements(endorsements)||requirements.length!==endorsements.items.length)return false;
    const withdrawals=new Map(),signed=new Map(),retracted=new Map(),required=new Map();
    for(const e of item.events){
      const key=e.data.payeeId;
      if(e.action==='require_endorsement')required.set(key,e);
      if(e.action==='withdraw_endorsement_requirement'){
        if(!required.has(key)||withdrawals.has(key)||signed.has(key))return false;
        withdrawals.set(key,e);
      }
      if(e.action==='record_endorsement'){
        if(required.get(key)?.sha256!==e.data.requirementSha256||withdrawals.has(key)||signed.has(key)||e.data.endorsementDate<c.heldCheck.checkDate)return false;
        signed.set(key,e);
      }
      if(e.action==='retract_endorsement'){
        if(signed.get(key)?.sha256!==e.data.endorsementSha256)return false;
        signed.delete(key);retracted.set(key,e);
      }
    }
    const byId=new Map(endorsements.items.map(i=>[i.payeeId,i]));
    for(const e of requirements){
      const retained=byId.get(e.id),w=withdrawals.get(e.id);
      if(!retained||e.sha256!==retained.requirement.sha256||e.revision!==retained.requirement.revision||e.actor!==retained.requiredBy||e.createdAt!==retained.requiredAt||
        !Object.keys(e.data).every(k=>e.data[k]===retained[k])||(w?.sha256??null)!==(retained.withdrawal?.event.sha256??null))return false;
      if(w&&(!['reason','sourceReference','instructionDate'].every(k=>w.data[k]===retained.withdrawal[k])||
        w.actor!==retained.withdrawal.actor||w.createdAt!==retained.withdrawal.createdAt||w.id!==retained.withdrawal.event.id||w.revision!==retained.withdrawal.event.revision))return false;
      for(const [entry,source] of [[retained.endorsement,signed.get(e.id)],[retained.lastRetraction,retracted.get(e.id)]]){
        if(Boolean(entry)!==Boolean(source))return false;
        if(source&&(entry.event.sha256!==source.sha256||entry.event.id!==source.id||entry.event.revision!==source.revision||
          entry.actor!==source.actor||entry.createdAt!==source.createdAt||!Object.keys(source.data).every(k=>canonicalReportJson(entry[k])===canonicalReportJson(source.data[k]))))return false;
      }
    }
  }
  return true;
}
