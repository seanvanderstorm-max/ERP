import {bad,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceDay} from './mortgage-endorsements.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {fileConflict} from './depreciation-errors.js';
import {voidableFilings} from './depreciation-deficiencies.js';
import {carrierDecisionView} from './depreciation-decisions.js';

export const isFiling=(action:string)=>action==='record_filing'||action==='void_filing_receipt';
export const emptyFilings=()=>({items:[] as V[],current:null});
export function filingInput(p:V):V{
  const head=['action','expectedRevision','expectedSha256'],base={action:p.action,...headPin(p)};
  if(p.action==='void_filing_receipt'){
    exact(p,[...head,'filingId','filingSha256','reason','sourceReference']);if(!sha(p.filingSha256))return bad('Select this filing receipt’s exact checksum.');
    return {...base,filingId:id(p.filingId),filingSha256:p.filingSha256,reason:wording(p.reason,500,'the reason for voiding the filing observation'),sourceReference:wording(p.sourceReference,200,'the correction source')};
  }
  exact(p,[...head,'packetVersion','packetSha256','reviewSha256','filedDate','carrierReference','channel','recipientName','evidence']);
  if(!positive(p.packetVersion)||!sha(p.packetSha256)||!sha(p.reviewSha256))return bad('Select the exact packet edition and its accepted readiness review.');
  if(p.channel!==null&&!['carrier_portal','email','mail','courier','other'].includes(p.channel))return bad('Select a known filing channel or leave it unspecified.');
  return {...base,packetVersion:p.packetVersion,packetSha256:p.packetSha256,reviewSha256:p.reviewSha256,filedDate:sourceDay(p.filedDate),
    carrierReference:wording(p.carrierReference,200,'the actual carrier filing reference'),channel:p.channel,recipientName:p.recipientName===null?null:wording(p.recipientName,200,'the receiving person or desk'),
    evidence:collectionEvidence(p.evidence)};
}
function observedFiling(p:V){return {filedDate:p.filedDate,carrierReference:p.carrierReference,channel:p.channel,recipientName:p.recipientName,evidence:p.evidence};}
export function filingCandidates(file:V|null,events:V[]){
  const reviews:V[]=file?.packetReviews?.items??[],active=new Set((file?.filings?.items as V[]|undefined)?.filter(f=>f.status==='recorded').map(f=>f.packet.sha256));
  const accepted=new Map(reviews.filter(r=>r.decision==='accept'&&!active.has(r.packet.sha256)).map(r=>[r.packet.sha256,r]));
  const candidates:V[]=[];
  for(const e of events){
    const review=accepted.get(e.sha256);if(e.action!=='prepare_packet'||!review)continue;
    candidates.push({packetVersion:e.data.version,packet:review.packet,review:review.event,title:e.data.title,totalRequestedCents:e.data.totalRequestedCents});
  }
  return candidates.reverse();
}
export function filingFacts(cmd:V,file:V|null,eventId:string,createdAt:string,_actor:string,events:V[]):V{
  if(!file)return fileConflict('Open the depreciation file before recording a carrier filing.');
  if(cmd.action==='void_filing_receipt'){
    const entry=(file.filings?.items as V[]|undefined)?.find(v=>v.filingId===cmd.filingId&&v.status==='recorded'&&v.event.sha256===cmd.filingSha256);
    if(!entry)return fileConflict('Select an active filing receipt on this file.');
    if(!voidableFilings(file).includes(cmd.filingId))return fileConflict('This filing is the source of a retained carrier request or decision. Correct any erroneous dependent observation first.');
    return {filingId:cmd.filingId,filingSha256:cmd.filingSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  const candidate=filingCandidates(file,events).find(v=>v.packetVersion===cmd.packetVersion&&v.packet.sha256===cmd.packetSha256&&v.review.sha256===cmd.reviewSha256);
  if(!candidate)return fileConflict('Select an independently accepted packet edition without an active filing receipt.');
  const reviewed=(file.packetReviews.items as V[]).find(r=>r.event.sha256===candidate.review.sha256)!;
  if(cmd.filedDate<calendarDay(reviewed.createdAt,checklistZone)||cmd.filedDate>calendarDay(createdAt,checklistZone))
    return bad('Enter the actual filing date from the accepted review day through today.');
  return {filingId:eventId,...candidate,...observedFiling(cmd)};
}
export function retainedFiling(e:V){
  const d=e.data,fields=e.action==='void_filing_receipt'?d:{packetVersion:d.packetVersion,packetSha256:d.packet.sha256,reviewSha256:d.review.sha256,...observedFiling(d)};
  return filingInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectFiling(file:V,e:V){
  const d=e.data,items:V[]=file.filings?.items??[],stamp={event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  const next=e.action==='record_filing'?[...items,{...d,...stamp,status:'recorded',voided:null}]:items.map(v=>v.filingId!==d.filingId?v:
    {...v,status:'voided',voided:{reason:d.reason,sourceReference:d.sourceReference,...stamp}});
  const current=next.reduce<V|null>((best,v)=>v.status==='recorded'&&(!best||v.packetVersion>best.packetVersion)?v:best,null);
  const updated={...file,filings:{items:next,current}};
  return file.carrierDecisions?{...updated,carrierDecisions:carrierDecisionView(updated)}:updated;
}
