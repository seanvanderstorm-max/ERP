import {bad,headPin,positive,sha,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {carrierDecisionView} from './depreciation-decisions.js';
import {fileConflict} from './depreciation-errors.js';
import {sourceParagraph} from './mortgage-draws.js';

export function recoverabilityReport(file:V,selected:V){
  const original=file.statement,max=selected.recoverableDepreciationCents;
  const excess=(amount:string)=>max===null?null:String(BigInt(amount)>BigInt(max)?BigInt(amount)-BigInt(max):0n);
  const decisions=carrierDecisionView(file);
  const activeMatches:V[]=(file.receiptMatches?.items??[]).filter((m:V)=>m.status==='recorded');
  const matches=new Map<string,{cents:bigint;pins:V[]}>();
  for(const m of activeMatches){
    const row=matches.get(m.filingId)??{cents:0n,pins:[]};row.cents+=BigInt(m.amountCents);
    row.pins.push({match:m.event,decisionId:m.decisionId,amountCents:m.amountCents,sourceStatus:m.application.sourceStatus});matches.set(m.filingId,row);
  }
  const byFiling=new Map<string,V[]>();
  for(const d of decisions.items)if(d.status==='recorded'){
    const pins=byFiling.get(d.filingId)??[];pins.push({decision:d.event,approvedCents:d.approvedCents,deniedCents:d.deniedCents});byFiling.set(d.filingId,pins);
  }
  const filings=decisions.byFiling.map(f=>{
    const observed=matches.get(f.filingId),matched=String(observed?.cents??0n);
    return {...f,decisions:byFiling.get(f.filingId)??[],receiptMatches:observed?.pins??[],matchedCents:matched,remainingApprovedCents:String(BigInt(f.approvedCents)-BigInt(matched)),
      requestedOverCents:excess(f.requestedCents),approvedOverCents:excess(f.approvedCents),matchedOverCents:excess(matched)};
  });
  // Distinct allocated cents are shared across receipt representations and filing editions.
  // Requests and approvals can be restatements on another edition and stay separate.
  const distinct=String(filings.reduce((n,f)=>n+BigInt(f.matchedCents),0n));
  const facts={format:'roofus-recoverability-review-v1',claimId:file.claimId,jobId:file.jobId,fileId:file.fileId,originalStatement:original,selectedStatement:selected,
    originalMaximumCents:file.recoverableMaximumCents,selectedMaximumCents:max,changeCents:max===null?null:String(BigInt(max)-BigInt(file.recoverableMaximumCents)),
    filings,current:filings.find(f=>f.filingId===decisions.current?.filingId)??null,distinctMatchedCents:distinct,distinctMatchedOverCents:excess(distinct),financialEffect:'none'};
  return {...facts,sha256:proposalHash(facts)};
}
export const canRecordRecoverability=(file:V,report:V)=>report.selectedStatement.revision>file.statement.revision&&
  !(file.recoverabilityReviews?.items as V[]|undefined)?.some(r=>r.report.sha256===report.sha256);
export function recoverabilityInput(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','statementRevision','statementSha256','reportSha256','note']);
  if(!positive(p.statementRevision)||!sha(p.statementSha256)||!sha(p.reportSha256))return bad('Select the saved statement edition and the comparison you reviewed.');
  return {action:p.action,...headPin(p),statementRevision:p.statementRevision,statementSha256:p.statementSha256,reportSha256:p.reportSha256,note:sourceParagraph(p.note,1000,'your conclusion on revised recoverability')};
}
export function recoverabilityFacts(cmd:V,file:V|null,eventId:string,_createdAt:string,_actor:string,_events:V[],related?:V):V{
  if(!file||!related||cmd.statementRevision!==related.revision||cmd.statementSha256!==related.sha256)return fileConflict('Select a carrier statement revision issued for this file.');
  const report=recoverabilityReport(file,related);
  if(report.sha256!==cmd.reportSha256||!canRecordRecoverability(file,report))return fileConflict('Refresh the comparison and choose a revised statement with unreviewed facts.');
  return {reviewId:eventId,report,note:cmd.note};
}
export function retainedRecoverability(e:V){
  const {report,note}=e.data;return recoverabilityInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,statementRevision:report.selectedStatement.revision,
    statementSha256:report.selectedStatement.sha256,reportSha256:report.sha256,note});
}
export function projectRecoverability(file:V,e:V){
  const entry={...e.data,event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  return {...file,recoverabilityReviews:{items:[...(file.recoverabilityReviews?.items??[]),entry],latest:entry}};
}
