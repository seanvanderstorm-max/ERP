import {bad,headPin,id,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {caseConflict} from './mortgage-errors.js';

export const payeeKey=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
export const isPayeeAction=(action:string)=>['require_endorsement','withdraw_endorsement_requirement'].includes(action);
export function sourceDay(day:unknown):string{
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'0001-01-01'||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||
    new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)return bad('Enter a valid calendar date.');
  return day;
}
export function payeeInput(p:V):V{
  const keys=['action','expectedRevision','expectedSha256','instructionDate'],required=p.action==='require_endorsement';
  exact(p,[...keys,...(required?['payeeName','payeeReference','instructionSource']:['payeeId','reason','sourceReference'])]);
  const instructionDate=p.instructionDate===null?null:sourceDay(p.instructionDate);
  const facts=required?{payeeName:wording(p.payeeName,200,'the named payee'),payeeReference:p.payeeReference===null?null:wording(p.payeeReference,100,'the payee identifier'),
    instructionSource:wording(p.instructionSource,200,'the lender instruction source')}:{payeeId:id(p.payeeId),reason:wording(p.reason,500,'the reason for withdrawing the requirement'),
    sourceReference:wording(p.sourceReference,200,'the source confirming withdrawal')};
  return {action:p.action,...headPin(p),instructionDate,...facts};
}
export function payeeFacts(cmd:V,record:V|null,eventId:string,createdAt:string){
  if(!record)return caseConflict('Open the collection case before recording lender instructions.');
  if(cmd.instructionDate!==null&&cmd.instructionDate>createdAt.slice(0,10))return bad('The lender instruction date cannot be later than today.');
  const items:V[]=record.endorsements?.items??[];
  if(cmd.action==='require_endorsement'){
    if(items.some(v=>v.status!=='withdrawn'&&payeeKey(v.payeeName)===payeeKey(cmd.payeeName)&&
      (!v.payeeReference||!cmd.payeeReference||payeeKey(v.payeeReference)===payeeKey(cmd.payeeReference))))
      return caseConflict('This payee already has an active requirement. Distinct people with the same name need separate identifiers.');
    return {payeeId:eventId,payeeName:cmd.payeeName,payeeReference:cmd.payeeReference,instructionSource:cmd.instructionSource,instructionDate:cmd.instructionDate};
  }
  const target=items.find(v=>v.payeeId===cmd.payeeId);if(!target||target.status==='withdrawn')return caseConflict('Choose an active payee requirement on this check.');
  return {payeeId:cmd.payeeId,reason:cmd.reason,instructionDate:cmd.instructionDate,sourceReference:cmd.sourceReference};
}
export function retainedPayeeCommand(e:V){
  const {data}=e,fields=e.action==='require_endorsement'?{payeeName:data.payeeName,payeeReference:data.payeeReference,instructionSource:data.instructionSource}:
    {payeeId:data.payeeId,reason:data.reason,sourceReference:data.sourceReference};
  return payeeInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,instructionDate:data.instructionDate,...fields});
}
export const emptyEndorsements=()=>({items:[] as V[],outstandingCount:0});
export function projectPayee(record:V,e:V){
  const prior:V[]=record.endorsements?.items??[],event={id:e.id,revision:e.revision,sha256:e.sha256},data=e.data;
  const items=e.action==='require_endorsement'?[...prior,{...data,status:'outstanding',requiredAt:e.createdAt,requiredBy:e.actor,requirement:event,withdrawal:null}]:
    prior.map(v=>v.payeeId===data.payeeId?{...v,status:'withdrawn',withdrawal:{reason:data.reason,sourceReference:data.sourceReference,instructionDate:data.instructionDate,
      actor:e.actor,createdAt:e.createdAt,event}}:v);
  return {...record,endorsements:{items,outstandingCount:items.filter(v=>v.status==='outstanding').length}};
}
