import {bad,headPin,positive,sha,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {fileConflict} from './depreciation-errors.js';
import {sourceParagraph} from './mortgage-draws.js';

export function packetReviewInput(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','packetVersion','packetSha256','decision','reason']);
  if(!positive(p.packetVersion)||!sha(p.packetSha256)||!['accept','return'].includes(p.decision))return bad('Select the exact packet and an acceptance or return decision.');
  return {action:p.action,...headPin(p),packetVersion:p.packetVersion,packetSha256:p.packetSha256,decision:p.decision,reason:sourceParagraph(p.reason,1000,'the review reason')};
}
function readiness(file:V,packet:V){
  const items:V[]=file.completionChecklist?.items??[],attachments:V[]=packet.evidence;
  const selected=new Map(attachments.map(a=>[a.itemId,a])),issues:V[]=[];
  for(const item of items){
    const saved=selected.get(item.itemId);
    if(item.status==='withdrawn'&&!saved)continue;
    const kind=item.status==='withdrawn'?'withdrawn':!saved?'missing':item.status!=='completed'||item.completion?.event.sha256!==saved.completion.sha256?'stale':null;
    if(kind)issues.push({itemId:item.itemId,itemName:item.itemName,kind});
  }
  return issues;
}
export function packetReviewView(file:V|null,actor:string,canWrite:boolean,mayReadPrivate:boolean){
  const edition:V|null=file?.requestPackets?.latest??null,packet=edition?.event??null,packetVersion=edition?.version??null;
  const review:V|null=(file?.packetReviews?.items as V[]|undefined)?.find(r=>r.packet.sha256===packet?.sha256)??null;
  const status=!edition?'no_packet':!review?'awaiting_review':review.decision==='accept'?'accepted':'returned';
  const issues=edition&&file?readiness(file,edition):[];
  const canReview=!!edition&&!review&&canWrite&&edition.actor!==actor&&(mayReadPrivate||!edition.evidence.some((a:V)=>a.evidence.kind==='job_document'));
  return {status,packet,packetVersion,review,issues,canAccept:canReview&&!issues.length,canReturn:canReview};
}
export function reviewFacts(cmd:V,file:V|null,_eventId:string,_createdAt:string,actor:string):V{
  const view=packetReviewView(file,actor,true,true),edition=file?.requestPackets?.latest;
  if(!edition||view.packetVersion!==cmd.packetVersion||view.packet.sha256!==cmd.packetSha256)return fileConflict('Choose the current saved packet edition for review.');
  if(edition.actor===actor)return fileConflict('A different staff member must review the packet prepared by this person.');
  if(view.review)return fileConflict('This exact packet edition already has a review decision.');
  if(cmd.decision==='accept'&&view.issues.length)return fileConflict('Resolve incomplete or superseded evidence in a corrected packet before accepting it.');
  return {packet:view.packet,packetVersion:view.packetVersion,decision:cmd.decision,reason:cmd.reason};
}
export function retainedReview(e:V){
  const d=e.data;return packetReviewInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,
    packetVersion:d.packetVersion,packetSha256:d.packet.sha256,decision:d.decision,reason:d.reason});
}
export function projectReview(file:V,e:V){
  const entry={...e.data,event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  return {...file,packetReviews:{items:[...(file.packetReviews?.items??[]),entry]}};
}
