import {handoffReportHash} from './claim-handoff.mjs';
import {editionDigest} from './supplement-package-editions.mjs';

export const submissionActions={
  withdraw:{before:'active',after:'withdrawn',label:'Record withdrawal',receipt:'Withdrawal',confirm:'Confirm withdrawal'},
  reinstate:{before:'withdrawn',after:'active',label:'Record reinstatement',receipt:'Reinstatement',confirm:'Confirm reinstatement'},
  correct_withdrawal:{before:'withdrawn',after:'active',label:'Correct mistaken withdrawal',receipt:'Withdrawal correction',confirm:'Confirm withdrawal correction'}
};
export function validStatusFields(fields,earliest,today){
  const {observedDate}=fields;
  const date=new Date(observedDate+'T12:00:00Z');
  if(!/^\d{4}-\d\d-\d\d$/.test(observedDate)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==observedDate||
      observedDate<earliest||observedDate>today)throw Error('Choose a valid status date within the displayed range.');
  const sourceReference=fields.sourceReference?.trim(),reason=fields.reason?.trim();
  if(!sourceReference||sourceReference.length>200||!reason||reason.length>1000)throw Error('Enter the evidence reference and the reason for this change.');
  return {observedDate,sourceReference,reason};
}
export async function verifyStatusEvent(event,submission){
  const action=submissionActions[event?.action];
  if(!event||!Object.hasOwn(submissionActions,event.action)||event.submissionId!==submission.id||event.submissionSha256!==submission.sha256||
    event.supplementId!==submission.supplementId||event.claimId!==submission.claimId||event.jobId!==submission.jobId||event.branchId!==submission.branchId||
    event.timeZone!==submission.timeZone||event.previousStatus!==action.before||event.status!==action.after||!Number.isSafeInteger(event.revision)||
    event.revision<1||(event.revision===1?event.previousSha256!==null||event.action!=='withdraw':!editionDigest(event.previousSha256))||
    !editionDigest(event.sha256)||typeof event.actor!=='string'||!event.actor||!Number.isFinite(Date.parse(event.createdAt)))throw Error('The status change could not be verified.');
  validStatusFields(event,submission.submittedDate,'9999-12-31');
  const {sha256,...fields}=event;
  if(await handoffReportHash(fields)!==sha256)throw Error('The status change checksum could not be verified.');
  return event;
}
export async function verifyStatusSummary(report,submission){
  if(!report||report.submissionId!==submission.id||report.submissionSha256!==submission.sha256||report.supplementId!==submission.supplementId||
    report.timeZone!==submission.timeZone||report.submittedDate!==submission.submittedDate||!Number.isSafeInteger(report.revision)||report.revision<0||
    (report.revision===0?report.latest!==null||report.status!=='active':report.latest?.revision!==report.revision||report.latest?.status!==report.status))
    throw Error('The submission status could not be verified.');
  if(report.latest)await verifyStatusEvent(report.latest,submission);
  return report;
}
