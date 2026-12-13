import {handoffReportHash} from './claim-handoff.mjs';
import {verifySupplementPackage} from './supplement-package.mjs';

export const editionDigest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function validEditionSummary(e,supplement){
  return Boolean(e&&e.supplementId===supplement.id&&typeof e.id==='string'&&Number.isSafeInteger(e.revision)&&e.revision>0&&
    (e.revision===1?e.previousSha256===null:editionDigest(e.previousSha256))&&editionDigest(e.sha256)&&editionDigest(e.sourceSha256)&&
    typeof e.note==='string'&&e.note.trim()&&typeof e.actor==='string'&&Number.isFinite(Date.parse(e.createdAt)));
}
export function validEditionPage(page,supplement,before=null){
  if(page?.supplementId!==supplement.id||!editionDigest(page.currentSourceSha256)||!Number.isSafeInteger(page.revision)||page.revision<0||
    !Array.isArray(page.items)||page.items.length>25||page.items.length===0&&page.revision>0&&before===null)return false;
  const start=before===null?page.revision:before-1;
  return page.items.every((item,i)=>validEditionSummary(item,supplement)&&item.revision===start-i&&
    item.sourceChanged===(item.sourceSha256!==page.currentSourceSha256))&&
    (page.nextBeforeRevision===null||page.items.length>0&&page.nextBeforeRevision===page.items.at(-1).revision&&page.nextBeforeRevision>1);
}
export async function verifyEdition(edition,claim,supplement){
  if(!validEditionSummary(edition,supplement)||edition.claimId!==claim.id||edition.jobId!==claim.jobId||edition.branchId!==claim.branchId||
    edition.supplementVersionId!==edition.report?.supplement?.versionId)throw Error('The saved package edition could not be verified.');
  await verifySupplementPackage({capturedAt:edition.createdAt,sourceSha256:edition.sourceSha256,report:edition.report},claim,supplement);
  const {sha256,sourceChanged,...saved}=edition;
  if(await handoffReportHash(saved)!==sha256)throw Error('The saved edition checksum could not be verified.');
  return edition;
}
