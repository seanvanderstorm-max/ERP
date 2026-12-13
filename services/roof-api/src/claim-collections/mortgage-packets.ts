import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {caseConflict} from './mortgage-errors.js';
import {protectedPackets} from './mortgage-document-issues.js';

const channels=['email','lender_portal','mail','courier','in_person','other'];
export const isPacketAction=(action:string)=>action==='deliver_packet'||action==='void_packet_observation';
export function packetInput(p:V):V{
  const keys=['action','expectedRevision','expectedSha256'];
  if(p.action==='deliver_packet'){
    exact(p,[...keys,'recipientName','channel','deliveredDate','deliveryReference','documents']);
    if(!channels.includes(p.channel)||!Array.isArray(p.documents)||!p.documents.length)return bad('Choose the delivery channel and at least one completed lender document.');
    const seen=new Set<string>();const documents=p.documents.map((d:V)=>{
      exact(d,['itemId','completionSha256']);const itemId=id(d.itemId);
      if(!sha(d.completionSha256)||seen.has(itemId))return bad('Select each completed document once with its receipt checksum.');
      seen.add(itemId);return {itemId,completionSha256:d.completionSha256};
    });
    return {action:p.action,...headPin(p),recipientName:wording(p.recipientName,200,'the actual recipient'),channel:p.channel,deliveredDate:sourceDay(p.deliveredDate),
      deliveryReference:wording(p.deliveryReference,200,'the delivery confirmation or source'),documents};
  }
  exact(p,[...keys,'packetId','packetSha256','reason','sourceReference']);
  if(!sha(p.packetSha256))return bad('Choose the recorded packet receipt and its checksum.');
  return {action:p.action,...headPin(p),packetId:id(p.packetId),packetSha256:p.packetSha256,reason:wording(p.reason,500,'the reason for voiding this observation'),
    sourceReference:wording(p.sourceReference,200,'the correction source')};
}
export function packetFacts(cmd:V,record:V|null,eventId:string,createdAt:string):V{
  if(!record)return caseConflict('Open the mortgage case before recording deliveries.');
  const packets:V[]=record.packets?.items??[];
  if(cmd.action==='void_packet_observation'){
    const p=packets.find(x=>x.packetId===cmd.packetId);
    if(p?.status!=='recorded'||p.receipt.sha256!==cmd.packetSha256)return caseConflict('Select an active delivery observation on this case.');
    if(protectedPackets(record).includes(p.packetId))return caseConflict('A retained lender notice references this receipt. Keep its delivery evidence available.');
    return {packetId:cmd.packetId,packetSha256:cmd.packetSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
  }
  if(cmd.deliveredDate>calendarDay(createdAt,checklistZone))return bad('Enter the actual date of delivery through today.');
  if(packets.some(x=>x.status==='recorded'&&x.channel===cmd.channel&&payeeKey(x.deliveryReference)===payeeKey(cmd.deliveryReference)))
    return caseConflict('The same channel and delivery reference are already recorded on this case.');
  const available=new Map<string,V>((record.documentChecklist?.items??[]).map((v:V)=>[v.itemId,v]));
  const documents=cmd.documents.map((selection:V)=>{
    const item=available.get(selection.itemId);
    if(!item||item.status!=='completed'||item.completion?.event.sha256!==selection.completionSha256)
      return caseConflict('Select the current completed document version on this check.');
    if(cmd.deliveredDate<item.completion.completedDate)return bad('A packet cannot predate the completion of a selected document.');
    return {itemId:item.itemId,documentName:item.documentName,ownerName:item.ownerName,request:item.request,completion:item.completion.event,
      completedDate:item.completion.completedDate,evidence:item.completion.evidence};
  });
  return {packetId:eventId,recipientName:cmd.recipientName,channel:cmd.channel,deliveredDate:cmd.deliveredDate,deliveryReference:cmd.deliveryReference,documents};
}
export function retainedPacketCommand(e:V){
  const d=e.data,fields=e.action==='deliver_packet'?{recipientName:d.recipientName,channel:d.channel,deliveredDate:d.deliveredDate,deliveryReference:d.deliveryReference,
    documents:d.documents.map((x:V)=>({itemId:x.itemId,completionSha256:x.completion.sha256}))}:d;
  return packetInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectPacket(record:V,e:V){
  const prior:V[]=record.packets?.items??[],event={id:e.id,revision:e.revision,sha256:e.sha256};
  const items=e.action==='deliver_packet'?[...prior,{...e.data,status:'recorded',receipt:event,actor:e.actor,createdAt:e.createdAt,voided:null}]:
    prior.map(p=>p.packetId!==e.data.packetId?p:{...p,status:'voided',voided:{reason:e.data.reason,sourceReference:e.data.sourceReference,event,actor:e.actor,createdAt:e.createdAt}});
  return {...record,packets:{items,count:items.length}};
}
export async function verifyPacketSources(c:PoolClient,ctx:RequestContext,job:V,documents:V[]){
  const checked=new Set<string>();
  for(const d of documents)if(d.evidence.kind==='job_document'&&!checked.has(d.evidence.versionId)){
    requireGrant(ctx,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,d.evidence,true);checked.add(d.evidence.versionId);
  }
}
