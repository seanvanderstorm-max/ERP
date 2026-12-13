import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {applicationPin} from './collection-application-capacity.js';
import {applicationFacts} from './collection-external-applications.js';
import {fileConflict} from './depreciation-errors.js';

export const isReceiptMatch=(a:string)=>a==='match_decision_receipt'||a==='void_decision_match';
export function receiptMatchView(file:V|null,items:V[]=file?.receiptMatches?.items??[]){
  const matched=new Map<string,bigint>();
  for(const m of items)if(m.status==='recorded')matched.set(m.decisionId,(matched.get(m.decisionId)??0n)+BigInt(m.amountCents));
  const byDecision=(file?.carrierDecisions?.items as V[]|undefined)?.filter(d=>d.status==='recorded'&&BigInt(d.approvedCents)>0n).map(d=>{
    const used=matched.get(d.decisionId)??0n;return {decisionId:d.decisionId,decision:d.event,filingId:d.filingId,approvedCents:d.approvedCents,
      matchedCents:String(used),remainingCents:String(BigInt(d.approvedCents)-used)};
  })??[];
  return {items,byDecision};
}
export function voidableDecisionIds(file:V|null):string[]{
  const used=new Set((file?.receiptMatches?.items as V[]|undefined)?.filter(m=>m.status==='recorded').map(m=>m.decisionId));
  return (file?.carrierDecisions?.items as V[]|undefined)?.filter(d=>d.status==='recorded'&&!used.has(d.decisionId)).map(d=>d.decisionId)??[];
}
export function receiptMatchInput(p:V):V{
  const head=['action','expectedRevision','expectedSha256','sourceReference'],base={action:p.action,...headPin(p),sourceReference:wording(p.sourceReference,200,'the source identifying this match or correction')};
  if(p.action==='void_decision_match'){
    exact(p,[...head,'matchId','matchSha256','reason']);if(!sha(p.matchSha256))return bad('Select the exact recorded receipt match.');
    return {...base,matchId:id(p.matchId),matchSha256:p.matchSha256,reason:wording(p.reason,500,'the reason for correcting the match')};
  }
  exact(p,[...head,'decisionId','decisionSha256','source','amountCents']);
  if(!sha(p.decisionSha256)||typeof p.amountCents!=='string'||!/^[1-9]\d{0,14}$/.test(p.amountCents))return bad('Select the approved carrier decision and enter positive whole cents.');
  return {...base,decisionId:id(p.decisionId),decisionSha256:p.decisionSha256,source:applicationPin(p.source),amountCents:p.amountCents};
}
export function receiptMatchFacts(cmd:V,file:V|null,eventId:string,_at:string,_actor:string,_events:V[],related?:V):V{
  const view=receiptMatchView(file);
  if(cmd.action==='void_decision_match'){
    const m=view.items.find(m=>m.matchId===cmd.matchId&&m.event.sha256===cmd.matchSha256&&m.status==='recorded');if(!m)return fileConflict('Choose the active decision receipt match.');
    return {matchId:cmd.matchId,matchSha256:cmd.matchSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  const basis=view.byDecision.find(d=>d.decisionId===cmd.decisionId&&d.decision.sha256===cmd.decisionSha256);
  if(!basis||!related||related.payerRole!=='carrier')return fileConflict('Select a recorded positive carrier approval and an eligible applied carrier receipt on the same job.');
  if(BigInt(cmd.amountCents)>BigInt(basis.remainingCents)||BigInt(cmd.amountCents)>BigInt(related.appliedCents))return fileConflict('The match exceeds the approved or applied amount.');
  return {matchId:eventId,decisionId:basis.decisionId,decision:basis.decision,filingId:basis.filingId,source:related.source,
    application:applicationFacts(related),amountCents:cmd.amountCents,sourceReference:cmd.sourceReference};
}
export function retainedReceiptMatch(e:V){
  const d=e.data,fields=e.action==='match_decision_receipt'?{decisionId:d.decisionId,decisionSha256:d.decision.sha256,source:d.source,amountCents:d.amountCents,sourceReference:d.sourceReference}:d;
  return receiptMatchInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectReceiptMatch(file:V,e:V){
  const d=e.data,prior:V[]=file.receiptMatches?.items??[],stamp={event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  const items=e.action==='match_decision_receipt'?[...prior,{...d,...stamp,status:'recorded',voided:null}]:
    prior.map(m=>m.matchId!==d.matchId?m:{...m,status:'voided',voided:{reason:d.reason,sourceReference:d.sourceReference,...stamp}});
  return {...file,receiptMatches:receiptMatchView(file,items)};
}
