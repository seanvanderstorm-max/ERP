import {bad,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {drawBalances} from './mortgage-draws.js';
import {caseConflict} from './mortgage-errors.js';

export const isDrawMatch=(action:string)=>action==='match_draw_release'||action==='void_draw_match';
export const emptyDrawMatches=()=>({items:[] as V[],count:0});
export function releasePin(e:V){
  return {id:e.id,checkId:e.checkId,revision:e.revision,sha256:e.sha256,releaseReference:e.release.releaseReference,
    sourceReference:e.release.sourceReference,releaseDate:e.release.releaseDate,amountCents:e.release.amountCents};
}
export function matchInput(p:V):V{
  const record=p.action==='match_draw_release';
  exact(p,['action','expectedRevision','expectedSha256','sourceReference',...(record?['drawId','termsSha256','releaseRevision','releaseSha256','amountCents','kind']:['matchId','matchSha256','reason'])]);
  const base={action:p.action,...headPin(p),sourceReference:wording(p.sourceReference,200,'the source of the draw match or correction')};
  if(!record){
    if(!sha(p.matchSha256))return bad('Select the current match checksum.');
    return {...base,matchId:id(p.matchId),matchSha256:p.matchSha256,reason:wording(p.reason,500,'the reason for voiding this match')};
  }
  if(!positive(p.releaseRevision)||p.releaseRevision<2||!sha(p.releaseSha256)||!sha(p.termsSha256))return bad('Select a specific recorded release and draw terms.');
  if(typeof p.amountCents!=='string'||!/^[1-9]\d{0,14}$/.test(p.amountCents)||!['partial','final'].includes(p.kind))return bad('Enter positive whole cents and whether the lender calls this a partial or final draw.');
  return {...base,drawId:id(p.drawId),termsSha256:p.termsSha256,releaseRevision:p.releaseRevision,releaseSha256:p.releaseSha256,amountCents:p.amountCents,kind:p.kind};
}
export function releaseBalance(items:V[],release:V){
  const matched=items.filter(v=>v.status==='recorded'&&v.release.id===release.id).reduce((sum,v)=>sum+BigInt(v.amountCents),0n);
  return {matchedCents:String(matched),remainingCents:String(BigInt(release.amountCents)-matched)};
}
export function matchFacts(cmd:V,record:V|null,eventId:string,_createdAt:string,source?:V):V{
  if(!record)return caseConflict('Open the mortgage collection case before matching draw releases.');
  const items:V[]=record.drawMatches?.items??[];
  if(cmd.action==='void_draw_match'){
    const active=items.find(v=>v.matchId===cmd.matchId&&v.status==='recorded');
    if(!active||active.match.sha256!==cmd.matchSha256)return caseConflict('Select the exact active draw match.');
    return {matchId:cmd.matchId,matchSha256:cmd.matchSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  if(!source||source.action!=='release'||source.checkId!==record.caseId||source.claimId!==record.claimId||source.jobId!==record.jobId||source.branchId!==record.branchId||
    source.revision!==cmd.releaseRevision||source.sha256!==cmd.releaseSha256)return caseConflict('Select an actual recorded release on the same held check.');
  const draw=(record.draws?.items as V[]|undefined)?.find(v=>v.drawId===cmd.drawId);
  if(!draw||draw.terms.sha256!==cmd.termsSha256||draw.finalMatch)return caseConflict('Select current terms for a draw still open for matching.');
  const release=releasePin(source),cents=BigInt(cmd.amountCents);
  if(items.some(v=>v.status==='recorded'&&v.drawId===draw.drawId&&v.release.id===release.id))return caseConflict('This release already has an active allocation on the selected draw.');
  if(cents>BigInt(draw.remainingCents)||cents>BigInt(releaseBalance(items,release).remainingCents))return caseConflict('The match exceeds the remaining amount on this draw or release.');
  return {matchId:eventId,drawId:draw.drawId,drawReference:draw.drawReference,terms:draw.terms,release,amountCents:cmd.amountCents,kind:cmd.kind,sourceReference:cmd.sourceReference};
}
export function retainedMatchCommand(e:V){
  const d=e.data,facts=e.action==='match_draw_release'?{drawId:d.drawId,termsSha256:d.terms.sha256,releaseRevision:d.release.revision,releaseSha256:d.release.sha256,
    amountCents:d.amountCents,kind:d.kind,sourceReference:d.sourceReference}:d;
  return matchInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...facts});
}
export function projectMatch(record:V,e:V){
  const d=e.data,event={id:e.id,revision:e.revision,sha256:e.sha256},prior:V[]=record.drawMatches?.items??[];
  const items=e.action==='match_draw_release'?[...prior,{...d,status:'recorded',match:event,actor:e.actor,createdAt:e.createdAt,voided:null}]:
    prior.map(v=>v.matchId!==d.matchId?v:{...v,status:'voided',voided:{reason:d.reason,sourceReference:d.sourceReference,event,actor:e.actor,createdAt:e.createdAt}});
  const drawId=items.find((v:V)=>v.matchId===d.matchId)!.drawId,active=items.filter((v:V)=>v.status==='recorded'&&v.drawId===drawId);
  const matched=active.reduce((sum:bigint,v:V)=>sum+BigInt(v.amountCents),0n),finalMatch=active.find((v:V)=>v.kind==='final')?.match??null;
  const draws=(record.draws.items as V[]).map(draw=>{
    if(draw.drawId!==drawId)return draw;
    const balances=drawBalances(draw.maximumCents,String(matched));
    return {...draw,...balances,finalMatch,availableToMatchCents:finalMatch?'0':balances.remainingCents};
  });
  return {...record,drawMatches:{items,count:items.length},draws:{items:draws,count:draws.length}};
}
