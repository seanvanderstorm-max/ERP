import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionEvidence,collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';

const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const pin=v=>v&&id(v.id)&&Number.isSafeInteger(v.revision)&&v.revision>0&&sha(v.sha256);
const receipt=v=>v&&text(v.actor)&&typeof v.createdAt==='string'&&Number.isFinite(Date.parse(v.createdAt))&&pin(v.event);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const normalized=v=>v.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
function sameProof(a,b){
  if(a.sha256&&b.sha256)return a.sha256===b.sha256;
  if(a.kind!==b.kind)return false;
  return a.kind==='job_document'?a.versionId===b.versionId:normalized(a.reference)===normalized(b.reference);
}
const eventPin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
function validNotice(d){
  return d&&id(d.issueId)&&id(d.itemId)&&sha(d.requestSha256)&&['missing','rejected'].includes(d.kind)&&
    (d.packet===null?d.kind==='missing':pin(d.packet))&&validDueDate(d.reportedDate)&&text(d.reason)&&text(d.sourceReference)&&
    (d.originalCompletion===null?d.kind==='missing':receipt(d.originalCompletion)&&validDueDate(d.originalCompletion.completedDate)&&validCollectionEvidence(d.originalCompletion.evidence));
}
export function validDocumentIssueEvent(e){
  if(e?.action==='report_document_issue')return validNotice(e.data)&&e.data.issueId===e.id;
  const d=e?.data;return e?.action==='correct_lender_document'&&d&&id(d.itemId)&&id(d.issueId)&&sha(d.issueSha256)&&validDueDate(d.correctedDate)&&text(d.reason)&&validCollectionEvidence(d.evidence);
}
export function validItemIssues(r){
  if(!Object.hasOwn(r,'issues'))return r.status!=='needs_correction';
  if(!Array.isArray(r.issues)||!r.issues.length)return false;
  let open=0;const seen=new Set();
  for(const issue of r.issues){
    if(!validNotice(issue)||issue.itemId!==r.itemId||seen.has(issue.issueId)||!pin(issue.notice)||issue.notice.id!==issue.issueId||!text(issue.actor)||!Number.isFinite(Date.parse(issue.createdAt)))return false;
    seen.add(issue.issueId);
    if(issue.status==='open'&&issue.correction===null){open++;continue;}
    const c=issue.correction;
    if(issue.status!=='corrected'||!receipt(c)||!text(c.reason)||!validDueDate(c.correctedDate)||c.correctedDate<issue.reportedDate||!validCollectionEvidence(c.evidence))return false;
  }
  return open===(r.status==='needs_correction'?1:0);
}
export function citedPackets(item,packets,kind){
  return packets.items.filter(p=>{
    if(p.status!=='recorded'||p.receipt.revision<item.originalRequest.revision)return false;
    const sent=p.documents.find(d=>d.itemId===item.itemId);
    return sent?sent.completion.sha256===item.completion?.event.sha256:kind==='missing';
  });
}
export function documentIssueCommand(report,item,form){
  if(!report.canManageChecklist||!report.case)throw Error('Reopen this case to check access to lender document corrections.');
  const head={expectedRevision:report.revision,expectedSha256:report.sha256,itemId:item.itemId};
  const today=report.documentChecklist.asOfDate;
  if(form.action==='correct_lender_document'){
    const issue=item.issues?.find(i=>i.issueId===form.issueId&&i.status==='open');
    if(item.status!=='needs_correction'||!issue)throw Error('Select the current open lender issue.');
    if(!validDueDate(form.correctedDate)||form.correctedDate<issue.reportedDate||form.correctedDate>today)throw Error('Use a correction date from the lender notice through today.');
    const evidence=collectionEvidence(form.evidence);
    if(issue.kind==='rejected'&&issue.originalCompletion&&sameProof(evidence,issue.originalCompletion.evidence))throw Error('Choose a different corrected document for this rejection.');
    return {...head,action:form.action,issueId:issue.issueId,issueSha256:issue.notice.sha256,correctedDate:form.correctedDate,
      reason:collectionText(form.reason,500,'the correction reason'),evidence};
  }
  if(item.status==='needs_correction'||!['rejected','missing'].includes(form.kind))throw Error('Choose an eligible item and the issue reported by the lender.');
  const packet=form.packetId?citedPackets(item,report.packets,form.kind).find(p=>p.packetId===form.packetId):null;
  if(form.packetId&&!packet||form.kind==='rejected'&&!packet)throw Error('Select the packet that delivered this document version.');
  if(!validDueDate(form.reportedDate)||form.reportedDate>today||packet&&form.reportedDate<packet.deliveredDate||
    item.requestedDate&&form.reportedDate<item.requestedDate)throw Error('Use the actual lender notice date from the request or delivery through today.');
  return {...head,action:'report_document_issue',requestSha256:item.request.sha256,kind:form.kind,packetId:packet?.packetId??null,packetSha256:packet?.receipt.sha256??null,
    reportedDate:form.reportedDate,reason:collectionText(form.reason,500,'the issue reason'),sourceReference:collectionText(form.sourceReference,200,'the lender notice source')};
}
export function applyRetainedIssue(row,event,packets){
  const d=event.data,p=eventPin(event),audit={actor:event.actor,createdAt:event.createdAt};
  if(event.action==='report_document_issue'){
    if(row.status==='needs_correction'||row.request.sha256!==d.requestSha256||!same(d.originalCompletion,row.completion))return false;
    if(d.packet){
      const packet=packets.get(d.packet.id);
      if(!packet||packet.status!=='recorded'||!same(d.packet,eventPin(packet.event))||packet.event.data.deliveredDate>d.reportedDate||
        packet.event.revision<row.originalRequest.revision)return false;
      const sent=packet.event.data.documents.find(line=>line.itemId===row.itemId);
      if(sent?sent.completion.sha256!==row.completion?.event.sha256:d.kind==='rejected')return false;
    }
    row.issues=[...(row.issues??[]),{...d,status:'open',notice:p,...audit,correction:null}];row.status='needs_correction';row.completion=null;return true;
  }
  const issue=row.issues?.find(i=>i.issueId===d.issueId);
  if(row.status!=='needs_correction'||issue?.status!=='open'||issue.notice.sha256!==d.issueSha256||d.correctedDate<issue.reportedDate||
    issue.kind==='rejected'&&issue.originalCompletion&&sameProof(issue.originalCompletion.evidence,d.evidence))return false;
  Object.assign(issue,{status:'corrected',correction:{correctedDate:d.correctedDate,reason:d.reason,evidence:d.evidence,...audit,event:p}});
  row.status='completed';row.completion={completedDate:d.correctedDate,evidence:d.evidence,...audit,event:p};return true;
}
