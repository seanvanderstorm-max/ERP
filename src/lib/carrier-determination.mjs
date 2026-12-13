import {dollarsToCents} from './supplement-format.mjs';
import {handoffReportHash} from './claim-handoff.mjs';
import {editionDigest} from './supplement-package-editions.mjs';
export const determinationNames={full_approval:'Full approval',partial_approval:'Partial approval',denial:'Denial'};
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
export function determinationAmount(decision,requested,entered){
  if(!Object.hasOwn(determinationNames,decision)||!cents(requested))throw Error('Select the documented carrier decision.');
  const approved=dollarsToCents(entered.trim());
  if(!cents(approved)||decision==='full_approval'&&approved!==requested||
    decision==='partial_approval'&&(approved==='0'||BigInt(approved)>=BigInt(requested))||decision==='denial'&&approved!=='0')
    throw Error('Enter the total approved for this decision. A partial approval must be above zero and below the submitted request.');
  return approved;
}
export async function verifyDetermination(e,submission,requested){
  if(!e||e.supplementId!==submission.supplementId||e.submissionId!==submission.id||e.submissionSha256!==submission.sha256||e.timeZone!==submission.timeZone||
    e.claimId!==submission.claimId||e.jobId!==submission.jobId||e.branchId!==submission.branchId||e.editionId!==submission.editionId||
    e.editionRevision!==submission.editionRevision||e.editionSha256!==submission.editionSha256||!cents(requested)||e.requestedCents!==requested||!cents(e.approvedCents)||
    !Object.hasOwn(determinationNames,e.decision)||!Number.isSafeInteger(e.revision)||e.revision<1||
    (e.revision===1?e.previousSha256!==null||e.replacementReason!==null:!editionDigest(e.previousSha256)||typeof e.replacementReason!=='string'||!e.replacementReason.trim())||
    !editionDigest(e.sha256)||typeof e.actor!=='string'||typeof e.sourceReference!=='string'||!e.sourceReference.trim()||
    typeof e.reason!=='string'||!e.reason.trim()||typeof e.determinationDate!=='string'||e.determinationDate<submission.submittedDate||
    (e.decision==='denial'?e.approvedCents!=='0':e.decision==='full_approval'?e.approvedCents!==requested:
      e.approvedCents==='0'||BigInt(e.approvedCents)>=BigInt(requested)))throw Error('The carrier determination could not be verified.');
  const {sha256,...saved}=e;
  if(await handoffReportHash(saved)!==sha256)throw Error('The carrier determination checksum could not be verified.');return e;
}
export async function verifyDeterminationReport(r,submission){
  if(!r||r.submissionId!==submission.id||r.submissionSha256!==submission.sha256||r.supplementId!==submission.supplementId||
    r.submittedDate!==submission.submittedDate||r.timeZone!==submission.timeZone||!cents(r.requestedCents)||!Number.isSafeInteger(r.revision)||r.revision<0||
    (r.revision===0?r.latest!==null||r.approvedCents!==null:r.latest?.revision!==r.revision||r.approvedCents!==r.latest.approvedCents))
    throw Error('The determination register could not be verified.');
  if(r.latest)await verifyDetermination(r.latest,submission,r.requestedCents);
  return r;
}
