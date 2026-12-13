import {handoffReportHash} from './claim-handoff.mjs';
import {editionDigest} from './supplement-package-editions.mjs';

export async function verifyEditionDecision(decision,edition){
  const e=decision;
  if(!e||typeof e.id!=='string'||e.supplementId!==edition.supplementId||e.claimId!==edition.claimId||e.jobId!==edition.jobId||
    e.branchId!==edition.branchId||e.editionId!==edition.id||e.editionRevision!==edition.revision||e.editionSha256!==edition.sha256||
    e.sourceSha256!==edition.sourceSha256||e.preparedBy!==edition.actor||typeof e.actor!=='string'||!e.actor||e.actor===e.preparedBy||
    !['approve','return'].includes(e.decision)||typeof e.reason!=='string'||!e.reason.trim()||e.reason.length>500||
    !Number.isFinite(Date.parse(e.createdAt))||!Number.isSafeInteger(e.revision)||e.revision<1||
    (e.revision===1?e.previousSha256!==null:!editionDigest(e.previousSha256))||!editionDigest(e.sha256))throw Error('The edition decision could not be verified.');
  const {sha256,superseded,...record}=e;
  if(await handoffReportHash(record)!==sha256)throw Error('The edition decision checksum could not be verified.');
  return e;
}
