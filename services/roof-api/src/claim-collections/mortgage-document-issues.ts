import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {caseConflict} from './mortgage-errors.js';

export const isDocumentIssue=(action:string)=>action==='report_document_issue'||action==='correct_lender_document';
export function issueInput(p:V):V{
  const keys=['action','expectedRevision','expectedSha256','itemId','reason'];
  if(p.action==='report_document_issue'){
    exact(p,[...keys,'requestSha256','kind','packetId','packetSha256','reportedDate','sourceReference']);
    if(!sha(p.requestSha256)||!['missing','rejected'].includes(p.kind)||(p.packetId===null?p.packetSha256!==null:!sha(p.packetSha256))||p.kind==='rejected'&&p.packetId===null)
      return bad('Select the document, and the exact delivery receipt for a rejected document.');
    return {action:p.action,...headPin(p),itemId:id(p.itemId),requestSha256:p.requestSha256,kind:p.kind,packetId:p.packetId===null?null:id(p.packetId),packetSha256:p.packetSha256,
      reportedDate:sourceDay(p.reportedDate),reason:wording(p.reason,500,'the reason given by the lender'),sourceReference:wording(p.sourceReference,200,'the lender notice reference')};
  }
  exact(p,[...keys,'issueId','issueSha256','correctedDate','evidence']);if(!sha(p.issueSha256))return bad('Select the outstanding lender notice.');
  return {action:p.action,...headPin(p),itemId:id(p.itemId),issueId:id(p.issueId),issueSha256:p.issueSha256,correctedDate:sourceDay(p.correctedDate),
    reason:wording(p.reason,500,'the correction explanation'),evidence:collectionEvidence(p.evidence)};
}
function sameProof(a:V,b:V){
  if(a.sha256&&b.sha256)return a.sha256===b.sha256;
  return a.kind==='job_document'&&b.kind==='job_document'?a.versionId===b.versionId:a.kind==='external_reference'&&b.kind==='external_reference'&&payeeKey(a.reference)===payeeKey(b.reference);
}
export function issueFacts(cmd:V,record:V|null,eventId:string,createdAt:string):V{
  const today=calendarDay(createdAt,checklistZone),item=record?.documentChecklist?.items.find((r:V)=>r.itemId===cmd.itemId);
  if(!item)return caseConflict('Choose the requested document on this mortgage case.');
  if(cmd.action==='report_document_issue'){
    if(item.request.sha256!==cmd.requestSha256||item.status==='needs_correction')return caseConflict('Select the current request with no outstanding lender notice.');
    const packet=cmd.packetId?(record!.packets?.items??[]).find((r:V)=>r.packetId===cmd.packetId):null;
    if(cmd.packetId&&(!packet||packet.status!=='recorded'||packet.receipt.sha256!==cmd.packetSha256||item.originalRequest.revision>packet.receipt.revision))
      return caseConflict('Choose an active receipt on this case that followed the original request.');
    const sent=packet?.documents.find((d:V)=>d.itemId===cmd.itemId);
    if(cmd.kind==='rejected'&&!sent||sent&&sent.completion.sha256!==item.completion?.event.sha256)
      return caseConflict('A rejected file must match the current document version in the selected packet.');
    if(cmd.reportedDate>today||item.requestedDate&&cmd.reportedDate<item.requestedDate||packet&&cmd.reportedDate<packet.deliveredDate)
      return bad('Enter the actual notice date from the request or cited delivery through today.');
    return {issueId:eventId,itemId:cmd.itemId,requestSha256:cmd.requestSha256,kind:cmd.kind,packet:packet?.receipt??null,reportedDate:cmd.reportedDate,
      reason:cmd.reason,sourceReference:cmd.sourceReference,originalCompletion:item.completion??null};
  }
  const issue=item.issues?.find((r:V)=>r.issueId===cmd.issueId);
  if(item.status!=='needs_correction'||issue?.status!=='open'||issue.notice.sha256!==cmd.issueSha256)return caseConflict('Choose the current notice for this specific document.');
  if(cmd.correctedDate<issue.reportedDate||cmd.correctedDate>today)return bad('Use an actual correction date from the notice date through today.');
  if(issue.kind==='rejected'&&issue.originalCompletion&&sameProof(issue.originalCompletion.evidence,cmd.evidence))return caseConflict('A rejected file requires distinct corrected evidence.');
  return {itemId:cmd.itemId,issueId:cmd.issueId,issueSha256:cmd.issueSha256,correctedDate:cmd.correctedDate,reason:cmd.reason,evidence:cmd.evidence};
}
export function retainedIssueCommand(e:V){
  const d=e.data,fields=e.action==='report_document_issue'?{itemId:d.itemId,requestSha256:d.requestSha256,kind:d.kind,packetId:d.packet?.id??null,packetSha256:d.packet?.sha256??null,
    reportedDate:d.reportedDate,reason:d.reason,sourceReference:d.sourceReference}:d;
  return issueInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields});
}
export function projectDocumentIssue(record:V,e:V){
  const d=e.data,event={id:e.id,revision:e.revision,sha256:e.sha256},items=(record.documentChecklist.items as V[]).map(item=>{
    if(item.itemId!==d.itemId)return item;
    if(e.action==='report_document_issue')return {...item,status:'needs_correction',completion:null,issues:[...(item.issues??[]),{
      ...d,status:'open',notice:event,actor:e.actor,createdAt:e.createdAt,correction:null}]};
    const completion={completedDate:d.correctedDate,evidence:d.evidence,actor:e.actor,createdAt:e.createdAt,event};
    const correction={correctedDate:d.correctedDate,reason:d.reason,evidence:d.evidence,actor:e.actor,createdAt:e.createdAt,event};
    return {...item,status:'completed',completion,issues:item.issues.map((i:V)=>i.issueId===d.issueId?{...i,status:'corrected',correction}:i)};
  });
  return {...record,documentChecklist:{items}};
}
export function protectedPackets(record:V|null):string[]{
  const refs=new Set<string>();for(const item of record?.documentChecklist?.items??[])for(const issue of item.issues??[])if(issue.packet)refs.add(issue.packet.id);
  return [...refs];
}
