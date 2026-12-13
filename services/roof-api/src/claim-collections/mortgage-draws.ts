import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {caseConflict} from './mortgage-errors.js';

export const isDrawTermsAction=(action:string)=>action==='record_draw_terms'||action==='revise_draw_terms';
export const emptyDraws=()=>({items:[] as V[],count:0});

export function sourceParagraph(value:unknown,max:number,label:string){
  if(typeof value!=='string')return bad('Enter '+label+'.');
  const text=value.replace(/\r\n/g,'\n').trim();
  if(!text||text.length>max||/\p{Cc}/u.test(value.replace(/\r\n|\n/g,'')))return bad('Enter '+label+' in 1 to '+max+' printable characters.');
  return text;
}
function sourceTerms(p:V){
  return {lenderName:p.lenderName,conditions:p.conditions,maximumCents:p.maximumCents,termsDate:p.termsDate,sourceReference:p.sourceReference};
}
export function drawInput(p:V):V{
  const first=p.action==='record_draw_terms';
  exact(p,['action','expectedRevision','expectedSha256','lenderName','conditions','maximumCents','termsDate','sourceReference',
    ...(first?['drawReference']:['drawId','termsSha256','reason'])]);
  if(typeof p.maximumCents!=='string'||!/^(0|[1-9]\d{0,14})$/.test(p.maximumCents))return bad('Enter the lender’s stated maximum in nonnegative whole cents.');
  if(!first&&!sha(p.termsSha256))return bad('Select the exact draw terms you are revising.');
  const subject=first?{drawReference:wording(p.drawReference,100,'the lender draw reference')}:
    {drawId:id(p.drawId),termsSha256:p.termsSha256,reason:wording(p.reason,500,'the reason for revising these terms')};
  return {action:p.action,...headPin(p),...subject,lenderName:wording(p.lenderName,200,'the lender named in the terms'),conditions:sourceParagraph(p.conditions,2000,'the lender’s stated draw conditions'),
    maximumCents:p.maximumCents,termsDate:p.termsDate===null?null:sourceDay(p.termsDate),sourceReference:wording(p.sourceReference,200,'the lender instruction reference')};
}
export function drawFacts(cmd:V,record:V|null,eventId:string,createdAt:string):V{
  if(!record)return caseConflict('Open the mortgage case before recording draw terms.');
  if(cmd.termsDate!==null&&cmd.termsDate>calendarDay(createdAt,checklistZone))return bad('Enter the lender’s actual terms date through today, or leave it unknown.');
  const items:V[]=record.draws?.items??[],terms=sourceTerms(cmd);
  if(cmd.action==='record_draw_terms'){
    if(items.some(v=>payeeKey(v.drawReference)===payeeKey(cmd.drawReference)))return caseConflict('This draw reference already has terms on this check. Open the existing draw to revise it.');
    return {drawId:eventId,drawReference:cmd.drawReference,...terms};
  }
  const prior=items.find(v=>v.drawId===cmd.drawId);
  if(!prior||prior.terms.sha256!==cmd.termsSha256)return caseConflict('Select the current draw terms on this check.');
  if(Object.entries(terms).every(([key,value])=>prior[key]===value))return caseConflict('Enter a revised source or a change to the lender’s terms.');
  return {drawId:cmd.drawId,termsSha256:cmd.termsSha256,reason:cmd.reason,...terms};
}
export function retainedDrawCommand(e:V){
  const fields={...e.data};if(e.action==='record_draw_terms')delete fields.drawId;
  return drawInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function drawBalances(maximumCents:string,matchedCents:string){
  const available=BigInt(maximumCents)-BigInt(matchedCents);
  return {matchedCents,remainingCents:String(available>0n?available:0n),overMatchedCents:String(available<0n?-available:0n)};
}
export function projectDraw(record:V,e:V){
  const prior:V[]=record.draws?.items??[],d=e.data,event={id:e.id,revision:e.revision,sha256:e.sha256},terms=sourceTerms(d);
  const revision={...terms,reason:d.reason??null,actor:e.actor,createdAt:e.createdAt,event};
  const items=e.action==='record_draw_terms'?[...prior,{drawId:d.drawId,drawReference:d.drawReference,...terms,terms:event,originalTerms:event,
    revisions:[revision],...drawBalances(d.maximumCents,'0')}]:prior.map(v=>{
      if(v.drawId!==d.drawId)return v;
      const balances=drawBalances(d.maximumCents,v.matchedCents);
      return {...v,...terms,terms:event,revisions:[...v.revisions,revision],...balances,
        ...(v.availableToMatchCents!==undefined?{availableToMatchCents:v.finalMatch?'0':balances.remainingCents}:{})};
    });
  return {...record,draws:{items,count:items.length}};
}
