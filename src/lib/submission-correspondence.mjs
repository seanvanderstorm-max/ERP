import {handoffReportHash} from './claim-handoff.mjs';
import {editionDigest} from './supplement-package-editions.mjs';

export const correspondenceNames={acknowledgment:'Acknowledgment',information_request:'Information request',reply:'Reply'};
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&
  new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export function correspondenceFields(form,submission,request,today){
  if(!Object.hasOwn(correspondenceNames,form.kind))throw Error('Choose a correspondence type.');
  if(!date(form.observedDate)||form.observedDate<submission.submittedDate||form.observedDate>today||
    form.kind==='reply'&&(!request||form.observedDate<request.observedDate))throw Error('Choose a date within the reported submission and request dates through today.');
  const sourceReference=form.sourceReference.trim(),note=form.note.trim();
  if(!sourceReference||sourceReference.length>200||!note||note.length>2000)throw Error('Enter a source reference and correspondence notes.');
  const dueDate=form.kind==='information_request'&&form.dueDate?form.dueDate:null;
  if(dueDate&&(!date(dueDate)||dueDate<form.observedDate))throw Error('The due date must be on or after the request date.');
  return {kind:form.kind,observedDate:form.observedDate,sourceReference,note,dueDate,requestId:form.kind==='reply'?request.id:null};
}
export async function verifyCorrespondence(e,submission){
  if(!e||typeof e.id!=='string'||e.supplementId!==submission.supplementId||e.claimId!==submission.claimId||e.jobId!==submission.jobId||
    e.branchId!==submission.branchId||e.submissionId!==submission.id||e.submissionSha256!==submission.sha256||e.timeZone!==submission.timeZone||
    !Number.isSafeInteger(e.revision)||e.revision<1||(e.revision===1?e.previousSha256!==null:!editionDigest(e.previousSha256))||
    !date(e.observedDate)||e.observedDate<submission.submittedDate||!Object.hasOwn(correspondenceNames,e.kind)||
    !((e.kind==='reply')?(typeof e.requestId==='string'&&editionDigest(e.requestSha256)&&Number.isInteger(e.requestRevision)&&e.requestRevision<e.revision&&
      e.requestRevision>0&&typeof e.requestReference==='string'):(e.requestId===null&&e.requestSha256===null&&e.requestRevision===null&&e.requestReference===null))||
    !(e.dueDate===null||e.kind==='information_request'&&date(e.dueDate)&&e.dueDate>=e.observedDate)||
    typeof e.note!=='string'||!e.note.trim()||typeof e.sourceReference!=='string'||!e.sourceReference.trim()||!editionDigest(e.sha256))
    throw Error('The recorded correspondence could not be verified.');
  const {sha256,...saved}=e;
  if(await handoffReportHash(saved)!==sha256)throw Error('The correspondence checksum could not be verified.');
  return e;
}
