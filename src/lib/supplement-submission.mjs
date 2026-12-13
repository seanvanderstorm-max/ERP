import {handoffReportHash} from './claim-handoff.mjs';
import {editionDigest} from './supplement-package-editions.mjs';

export const submissionChannels={email:'Email',carrier_portal:'Carrier portal',postal_mail:'Postal mail',in_person:'In person',other:'Other'};
export function submissionCalendarDate(when,timeZone){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(when));
  const date=Object.fromEntries(parts.map(p=>[p.type,p.value]));return date.year+'-'+date.month+'-'+date.day;
}
export function manualSubmissionFields(form,minDate,today){
  const text=(key,max)=>{
    const value=form[key]?.trim();if(!value||value.length>max)throw Error('Enter the submission recipient, confirmation reference and evidence source.');return value;
  };
  if(!Object.hasOwn(submissionChannels,form.channel))throw Error('Select how the submission was made.');
  const timestamp=Date.parse(form.submittedDate+'T12:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(form.submittedDate)||!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==form.submittedDate||
    form.submittedDate<minDate||form.submittedDate>today)throw Error('Choose a submission date from the approval date through today.');
  return {submittedDate:form.submittedDate,timeZone:form.timeZone,channel:form.channel,recipient:text('recipient',200),
    submissionReference:text('submissionReference',120),sourceReference:text('sourceReference',200)};
}
export async function verifySubmission(e,edition){
  if(!e||typeof e.id!=='string'||e.supplementId!==edition.supplementId||e.claimId!==edition.claimId||e.jobId!==edition.jobId||
    e.branchId!==edition.branchId||!Number.isSafeInteger(e.revision)||e.revision<1||!Number.isSafeInteger(e.editionRevision)||e.editionRevision<1||
    (e.revision===1?e.previousSha256!==null:!editionDigest(e.previousSha256))||!editionDigest(e.sha256)||!editionDigest(e.sourceSha256)||
    !editionDigest(e.reviewSha256)||!editionDigest(e.editionSha256)||typeof e.editionId!=='string'||typeof e.reviewId!=='string'||
    typeof e.actor!=='string'||typeof e.timeZone!=='string'||!e.timeZone||!Number.isFinite(Date.parse(e.createdAt)))throw Error('The external submission record could not be verified.');
  manualSubmissionFields(e,'0001-01-01','9999-12-31');
  const {sha256,superseded,...saved}=e;
  if(await handoffReportHash(saved)!==sha256)throw Error('The external submission checksum could not be verified.');
  return e;
}
