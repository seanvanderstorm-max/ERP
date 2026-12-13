import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {caseConflict} from './mortgage-errors.js';

export const isCustodyAction=(action:string)=>action==='transfer_custody'||action==='void_custody_handoff';
export function statedInstant(v:unknown):string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(v)||v.endsWith('-00:00'))
    return bad('Enter the actual time with seconds and its stated UTC offset.');
  sourceDay(v.slice(0,10));if(!Number.isFinite(Date.parse(v)))return bad('Enter a valid time and UTC offset.');return v;
}
export function custodyInput(p:V):V{
  const common=['action','expectedRevision','expectedSha256','sourceReference'];
  const transfer=p.action==='transfer_custody';exact(p,[...common,...(transfer?['releasedBy','receivedBy','transferredAt']:['handoffId','handoffSha256','reason'])]);
  if(!transfer&&!sha(p.handoffSha256))return bad('Select the current custody handoff and its checksum.');
  const facts=transfer?{releasedBy:wording(p.releasedBy,200,'the person or desk releasing the physical check'),receivedBy:wording(p.receivedBy,200,'the person or desk receiving it'),
    transferredAt:statedInstant(p.transferredAt)}:{handoffId:id(p.handoffId),handoffSha256:p.handoffSha256,reason:wording(p.reason,500,'the reason for correcting custody')};
  return {action:p.action,...headPin(p),sourceReference:wording(p.sourceReference,200,'the custody evidence reference'),...facts};
}
export function custodyFacts(cmd:V,record:V|null,eventId:string,createdAt:string):V{
  if(!record)return caseConflict('Open this check’s collection case before recording custody.');
  const active=(record.custody?.items as V[]|undefined)?.filter(p=>p.status==='recorded').at(-1);
  if(cmd.action==='void_custody_handoff'){
    if(!active||active.handoffId!==cmd.handoffId||active.receipt.sha256!==cmd.handoffSha256)return caseConflict('Only the latest active custody handoff can be corrected.');
    return {handoffId:cmd.handoffId,handoffSha256:cmd.handoffSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  if(payeeKey(cmd.releasedBy)===payeeKey(cmd.receivedBy))return bad('The releasing and receiving custodians must be distinguishable.');
  if(active&&payeeKey(cmd.releasedBy)!==payeeKey(active.receivedBy))return caseConflict('The releasing custodian must match the most recent recipient.');
  const utc=new Date(cmd.transferredAt).toISOString();
  if(cmd.transferredAt.slice(0,10)<record.heldCheck.checkDate||Date.parse(utc)>Date.parse(createdAt)||active&&Date.parse(utc)<Date.parse(active.transferredAtUtc))
    return bad('Enter an actual handoff at or after check issue and the preceding handoff, through the current time.');
  return {handoffId:eventId,releasedBy:cmd.releasedBy,receivedBy:cmd.receivedBy,transferredAt:cmd.transferredAt,transferredAtUtc:utc,
    sourceReference:cmd.sourceReference,previousHandoff:active?.receipt??null};
}
export function retainedCustodyCommand(e:V){
  const d=e.data,facts=e.action==='transfer_custody'?{releasedBy:d.releasedBy,receivedBy:d.receivedBy,transferredAt:d.transferredAt,sourceReference:d.sourceReference}:d;
  return custodyInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...facts});
}
export const emptyCustody=()=>({items:[] as V[],currentCustodian:null,latestHandoff:null});
export function projectCustody(record:V,e:V){
  const prior:V[]=record.custody?.items??[],event={id:e.id,revision:e.revision,sha256:e.sha256};
  const items=e.action==='transfer_custody'?[...prior,{...e.data,status:'recorded',receipt:event,actor:e.actor,createdAt:e.createdAt,voided:null}]:
    prior.map(p=>p.handoffId!==e.data.handoffId?p:{...p,status:'voided',voided:{reason:e.data.reason,sourceReference:e.data.sourceReference,event,actor:e.actor,createdAt:e.createdAt}});
  const active=items.filter((p:V)=>p.status==='recorded').at(-1);
  return {...record,custody:{items,currentCustodian:active?.receivedBy??null,latestHandoff:active?.receipt??null}};
}
