import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {journalStamp} from './collection-job-journal.js';
import {portionCents} from './collection-invoice-payers.js';
import {fileConflict} from './depreciation-errors.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceParagraph} from './mortgage-draws.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {sourceDay} from './mortgage-endorsements.js';

export const isResolution=(a:string)=>a==='record_resolution'||a==='reopen_resolution';
export function disputeResolutionView(d:V,items:V[]=d.resolution?.items??[]){
  const resolved=items.reduce((n,r)=>n+BigInt(r.remainingResolvedCents),0n);
  return {items,resolvedCents:String(resolved),remainingCents:d.status==='voided'?'0':String(BigInt(d.amountCents)-resolved)};
}
export function resolutionInput(p:V):V{
  const first=p.action==='record_resolution',extra=first?['disposition','resolvedDate']:['resolutionId','resolutionSha256','reopenedDate'];
  exact(p,['action','expectedRevision','expectedSha256','amountCents','reason','sourceReference','evidence',...extra]);
  const base={action:p.action,...headPin(p),amountCents:portionCents(p.amountCents),reason:sourceParagraph(p.reason,1000,'the basis for resolving or reopening this amount'),
    sourceReference:wording(p.sourceReference,200,'the supporting source'),evidence:collectionEvidence(p.evidence)};
  if(first){
    if(!['payer_accepts_charges','company_concession','clarified','other'].includes(p.disposition))return bad('Choose the observed disposition.');
    return {...base,disposition:p.disposition,resolvedDate:sourceDay(p.resolvedDate)};
  }
  if(!sha(p.resolutionSha256))return bad('Choose the exact resolution being reopened.');
  return {...base,resolutionId:id(p.resolutionId),resolutionSha256:p.resolutionSha256,reopenedDate:sourceDay(p.reopenedDate)};
}
export function resolutionFacts(cmd:V,d:V,eventId:string,at:string):V{
  const view=disputeResolutionView(d),common={amountCents:cmd.amountCents,reason:cmd.reason,sourceReference:cmd.sourceReference,evidence:cmd.evidence},today=calendarDay(at,checklistZone);
  if(d.status==='voided')return fileConflict('A voided dispute cannot be resolved or reopened.');
  if(cmd.action==='record_resolution'){
    if(cmd.resolvedDate<d.disputedDate||cmd.resolvedDate>today)return bad('Use the actual resolution date from the dispute date through today.');
    if(BigInt(cmd.amountCents)>BigInt(view.remainingCents))return fileConflict('The amount exceeds the remaining disputed portion.');
    return {resolutionId:eventId,...common,resolvedDate:cmd.resolvedDate,disposition:cmd.disposition};
  }
  const prior=view.items.find(r=>r.resolutionId===cmd.resolutionId&&r.event.sha256===cmd.resolutionSha256);
  if(!prior||BigInt(cmd.amountCents)>BigInt(prior.remainingResolvedCents))return fileConflict('Select an exact resolution with enough unreopened cents.');
  if(cmd.reopenedDate<prior.resolvedDate||cmd.reopenedDate>today)return bad('Use the actual reopening date from the original resolution date through today.');
  return {reopenId:eventId,resolutionId:cmd.resolutionId,resolutionSha256:cmd.resolutionSha256,...common,reopenedDate:cmd.reopenedDate};
}
export function projectResolution(d:V,e:V):V{
  const prior:V[]=d.resolution?.items??[],stamp=journalStamp(e),change={...e.data,...stamp};
  const items=e.action==='record_resolution'?[...prior,{...change,reopenedCents:'0',remainingResolvedCents:e.data.amountCents,reopenings:[]}]:
    prior.map(r=>r.resolutionId!==e.data.resolutionId?r:{...r,reopenedCents:String(BigInt(r.reopenedCents)+BigInt(e.data.amountCents)),
      remainingResolvedCents:String(BigInt(r.remainingResolvedCents)-BigInt(e.data.amountCents)),reopenings:[...r.reopenings,change]});
  const resolution=disputeResolutionView(d,items);return {...d,revision:e.revision,sha256:e.sha256,status:resolution.remainingCents==='0'?'resolved':'open',resolution};
}
