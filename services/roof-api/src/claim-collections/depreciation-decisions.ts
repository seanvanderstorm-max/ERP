import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceParagraph} from './mortgage-draws.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {fileConflict} from './depreciation-errors.js';
import {receiptMatchView,voidableDecisionIds} from './depreciation-receipt-matches.js';

export const isCarrierDecision=(action:string)=>action==='record_carrier_decision'||action==='void_carrier_decision';
export function carrierDecisionView(file:V|null,items:V[]=file?.carrierDecisions?.items??[]){
  const filings:V[]=file?.filings?.items??[],totals=new Map<string,{approved:bigint,denied:bigint}>();
  for(const entry of items){
    if(entry.status!=='recorded')continue;
    const amount=totals.get(entry.filingId)??{approved:0n,denied:0n};amount.approved+=BigInt(entry.approvedCents);amount.denied+=BigInt(entry.deniedCents);totals.set(entry.filingId,amount);
  }
  const byFiling=filings.filter(f=>f.status==='recorded').map(f=>{
    const {approved,denied}=totals.get(f.filingId)??{approved:0n,denied:0n};
    return {filingId:f.filingId,filing:f.event,packetVersion:f.packetVersion,requestedCents:f.totalRequestedCents,approvedCents:String(approved),deniedCents:String(denied),
      outstandingCents:String(BigInt(f.totalRequestedCents)-approved-denied)};
  });
  return {items,byFiling,current:byFiling.find(f=>f.filingId===file?.filings?.current?.filingId)??null};
}
function cents(v:unknown){
  if(typeof v!=='string'||!/^(0|[1-9]\d{0,14})$/.test(v))return bad('Enter nonnegative whole-cent amounts for the approved and denied portions.');return v;
}
function explanation(amount:string,value:unknown,label:string){
  if(amount!=='0')return sourceParagraph(value,1000,'the carrier’s reason for the '+label+' portion');
  if(value!==null)return bad('Leave the reason blank for a zero '+label+' portion.');return null;
}
function decisionFields(p:V){
  return {decisionDate:p.decisionDate,carrierReference:p.carrierReference,approvedCents:p.approvedCents,approvedReason:p.approvedReason,
    deniedCents:p.deniedCents,deniedReason:p.deniedReason,evidence:p.evidence};
}
export function carrierDecisionInput(p:V):V{
  const head=['action','expectedRevision','expectedSha256'],base={action:p.action,...headPin(p)};
  if(p.action==='void_carrier_decision'){
    exact(p,[...head,'decisionId','decisionSha256','reason','sourceReference']);if(!sha(p.decisionSha256))return bad('Select the exact carrier decision.');
    return {...base,decisionId:id(p.decisionId),decisionSha256:p.decisionSha256,reason:wording(p.reason,500,'the reason for correcting the carrier decision'),
      sourceReference:wording(p.sourceReference,200,'the correction source')};
  }
  exact(p,[...head,'filingId','filingSha256','decisionDate','carrierReference','approvedCents','approvedReason','deniedCents','deniedReason','evidence']);
  if(!sha(p.filingSha256))return bad('Select the exact filed request.');
  const approvedCents=cents(p.approvedCents),deniedCents=cents(p.deniedCents);
  if(approvedCents==='0'&&deniedCents==='0')return bad('A carrier determination must approve or deny a positive portion.');
  return {...base,filingId:id(p.filingId),filingSha256:p.filingSha256,decisionDate:sourceDay(p.decisionDate),carrierReference:wording(p.carrierReference,200,'the carrier decision reference'),
    approvedCents,approvedReason:explanation(approvedCents,p.approvedReason,'approved'),deniedCents,deniedReason:explanation(deniedCents,p.deniedReason,'denied'),evidence:collectionEvidence(p.evidence)};
}
export function carrierDecisionFacts(cmd:V,file:V|null,eventId:string,createdAt:string):V{
  if(!file)return fileConflict('Open the depreciation file and identify the filed request.');
  const view=carrierDecisionView(file);
  if(cmd.action==='void_carrier_decision'){
    const entry=view.items.find(v=>v.decisionId===cmd.decisionId&&v.event.sha256===cmd.decisionSha256&&v.status==='recorded');
    if(!entry)return fileConflict('Select a current recorded carrier decision.');
    if(!voidableDecisionIds(file).includes(entry.decisionId))return fileConflict('Correct existing receipt matches before voiding their source approval.');
    return {decisionId:cmd.decisionId,decisionSha256:cmd.decisionSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  const filed=(file.filings?.items as V[]|undefined)?.find(f=>f.filingId===cmd.filingId&&f.status==='recorded'&&f.event.sha256===cmd.filingSha256);
  if(!filed)return fileConflict('Select the exact active carrier filing addressed by this decision.');
  if(cmd.decisionDate<filed.filedDate||cmd.decisionDate>calendarDay(createdAt,checklistZone))return bad('Use the actual carrier decision date from the filing date through today.');
  if(view.items.some(v=>v.status==='recorded'&&v.filingId===filed.filingId&&payeeKey(v.carrierReference)===payeeKey(cmd.carrierReference)))return fileConflict('This carrier decision reference is already recorded for the filing.');
  const balance=view.byFiling.find(v=>v.filingId===filed.filingId)!;
  if(BigInt(cmd.approvedCents)+BigInt(cmd.deniedCents)>BigInt(balance.outstandingCents))return fileConflict('The approved and denied amounts together exceed the outstanding request on this filing.');
  return {decisionId:eventId,filingId:filed.filingId,filing:filed.event,packetVersion:filed.packetVersion,...decisionFields(cmd)};
}
export function retainedCarrierDecision(e:V){
  const d=e.data,fields=e.action==='record_carrier_decision'?{filingId:d.filingId,filingSha256:d.filing.sha256,...decisionFields(d)}:d;
  return carrierDecisionInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectCarrierDecision(file:V,e:V){
  const d=e.data,prior:V[]=file.carrierDecisions?.items??[],stamp={event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  const items=e.action==='record_carrier_decision'?[...prior,{...d,...stamp,status:'recorded',voided:null}]:
    prior.map(v=>v.decisionId!==d.decisionId?v:{...v,status:'voided',voided:{reason:d.reason,sourceReference:d.sourceReference,...stamp}});
  const updated={...file,carrierDecisions:carrierDecisionView(file,items)};
  return file.receiptMatches?{...updated,receiptMatches:receiptMatchView(updated)}:updated;
}
