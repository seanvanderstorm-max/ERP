import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceParagraph} from './mortgage-draws.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {fileConflict} from './depreciation-errors.js';

export const isDeficiency=(action:string)=>['record_deficiency','withdraw_deficiency','void_deficiency'].includes(action);
export const emptyDeficiencies=()=>({items:[] as V[],openCount:0,withdrawnCount:0,voidedCount:0});
export function deficiencyCounts(items:V[]){
  const openCount=items.filter(i=>i.status==='open'||i.status==='awaiting_carrier').length,withdrawnCount=items.filter(i=>i.status==='withdrawn').length;
  return {items,openCount,withdrawnCount,voidedCount:items.filter(i=>i.status==='voided').length,
    ...(items.some(i=>i.replies)?{resolvedCount:items.filter(i=>i.status==='resolved').length}:{})};
}
export function voidableFilings(file:V|null):string[]{
  const used=new Set((file?.deficiencies?.items as V[]|undefined)?.filter(d=>d.status!=='voided').map(d=>d.filingId));
  for(const d of (file?.carrierDecisions?.items??[]) as V[])if(d.status==='recorded')used.add(d.filingId);
  return (file?.filings?.items as V[]|undefined)?.filter(f=>f.status==='recorded'&&!used.has(f.filingId)).map(f=>f.filingId)??[];
}
function noticeData(p:V){
  return {itemName:p.itemName,requestText:p.requestText,carrierReference:p.carrierReference,noticeDate:p.noticeDate,dueDate:p.dueDate,amountCents:p.amountCents,evidence:p.evidence};
}
export function deficiencyInput(p:V):V{
  const head=['action','expectedRevision','expectedSha256'],base={action:p.action,...headPin(p)};
  if(p.action==='record_deficiency'){
    exact(p,[...head,'filingId','filingSha256','itemName','requestText','carrierReference','noticeDate','dueDate','amountCents','evidence']);
    if(!sha(p.filingSha256))return bad('Select the exact filed packet receipt.');
    if(p.amountCents!==null&&(typeof p.amountCents!=='string'||!/^(0|[1-9]\d{0,14})$/.test(p.amountCents)))return bad('Enter the amount actually stated by the carrier in whole cents, or leave it unknown.');
    return {...base,filingId:id(p.filingId),filingSha256:p.filingSha256,itemName:wording(p.itemName,200,'the requested item name'),
      requestText:sourceParagraph(p.requestText,2000,'the carrier’s actual request'),carrierReference:wording(p.carrierReference,200,'the carrier notice reference'),
      noticeDate:sourceDay(p.noticeDate),dueDate:p.dueDate===null?null:sourceDay(p.dueDate),amountCents:p.amountCents,evidence:collectionEvidence(p.evidence)};
  }
  const withdrawn=p.action==='withdraw_deficiency';
  exact(p,[...head,'deficiencyId','deficiencySha256','reason',...(withdrawn?['withdrawnDate','evidence']:['sourceReference'])]);
  if(!sha(p.deficiencySha256))return bad('Select the original carrier deficiency notice.');
  return {...base,deficiencyId:id(p.deficiencyId),deficiencySha256:p.deficiencySha256,reason:wording(p.reason,500,'the reason for the withdrawal or correction'),
    ...(withdrawn?{withdrawnDate:sourceDay(p.withdrawnDate),evidence:collectionEvidence(p.evidence)}:{sourceReference:wording(p.sourceReference,200,'the correction source')})};
}
export function deficiencyFacts(cmd:V,file:V|null,eventId:string,createdAt:string):V{
  if(!file)return fileConflict('Open the depreciation file and record the original carrier filing first.');
  const items:V[]=file.deficiencies?.items??[],today=calendarDay(createdAt,checklistZone);
  if(cmd.action==='record_deficiency'){
    const f=(file.filings?.items as V[]|undefined)?.find(f=>f.status==='recorded'&&f.filingId===cmd.filingId&&f.event.sha256===cmd.filingSha256);
    if(!f)return fileConflict('Select the actual filing receipt that this carrier notice addresses.');
    if(cmd.noticeDate<f.filedDate||cmd.noticeDate>today)return bad('The carrier notice date must be from the actual filing date through today.');
    if(items.some(i=>i.status!=='voided'&&i.filingId===f.filingId&&payeeKey(i.itemName)===payeeKey(cmd.itemName)&&payeeKey(i.carrierReference)===payeeKey(cmd.carrierReference)))
      return fileConflict('This item is already recorded from the same notice on this filing.');
    return {deficiencyId:eventId,filingId:f.filingId,filing:f.event,packetVersion:f.packetVersion,...noticeData(cmd)};
  }
  const row=items.find(i=>i.deficiencyId===cmd.deficiencyId&&i.event.sha256===cmd.deficiencySha256&&['open','awaiting_carrier'].includes(i.status));
  if(!row)return fileConflict('Select an open deficiency on this filing.');
  const common={deficiencyId:cmd.deficiencyId,deficiencySha256:cmd.deficiencySha256,reason:cmd.reason};
  if(cmd.action==='void_deficiency'){
    if(row.activeReply)return fileConflict('Correct active replies before voiding their source request.');
    return {...common,sourceReference:cmd.sourceReference};
  }
  if(cmd.withdrawnDate<row.noticeDate||cmd.withdrawnDate>today)return bad('The carrier withdrawal date must be from the notice date through today.');
  return {...common,withdrawnDate:cmd.withdrawnDate,evidence:cmd.evidence};
}
export function retainedDeficiency(e:V){
  const d=e.data,facts=e.action==='record_deficiency'?{filingId:d.filingId,filingSha256:d.filing.sha256,...noticeData(d)}:d;
  return deficiencyInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...facts});
}
export function projectDeficiency(file:V,e:V){
  const d=e.data,prior:V[]=file.deficiencies?.items??[],stamp={event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  let items:V[];
  if(e.action==='record_deficiency')items=[...prior,{...d,...stamp,status:'open',closure:null}];
  else{
    const withdrawn=e.action==='withdraw_deficiency',closure={action:e.action,reason:d.reason,...(withdrawn?{withdrawnDate:d.withdrawnDate,evidence:d.evidence}:{sourceReference:d.sourceReference}),...stamp};
    items=prior.map(i=>i.deficiencyId!==d.deficiencyId?i:{...i,status:withdrawn?'withdrawn':'voided',closure});
  }
  return {...file,deficiencies:deficiencyCounts(items)};
}
