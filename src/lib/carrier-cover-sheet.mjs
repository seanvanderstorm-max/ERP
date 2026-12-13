import {renderFieldDocument} from './print-field-document.mjs';
import {handoffReportHash} from './claim-handoff.mjs';
import {signedDollars} from './progress-retainage.mjs';
import {editionDigest} from './supplement-package-editions.mjs';

export const defaultCoverMessage='Please review this supplement for the referenced claim. Thank you.';

export async function verifyCoverSheet(result,edition,decision){
  const sheet=result?.coverSheet,b=result?.binding,r=edition.report;
  const expected={carrier:r.claim.carrier,claimReference:r.claim.claimReference,supplementTitle:r.supplement.title,
    supplementReference:r.supplement.reference,jobNumber:r.job.number,editionNumber:edition.revision,requestedCents:r.supplement.requestedCents,currency:'USD'};
  if(!sheet||Object.keys(sheet).length!==Object.keys(expected).length||!Object.entries(expected).every(([k,v])=>Object.hasOwn(sheet,k)&&sheet[k]===v)||
    ![sheet.carrier,sheet.claimReference,sheet.supplementTitle,sheet.jobNumber].every(v=>typeof v==='string')||
    sheet.supplementReference!==null&&typeof sheet.supplementReference!=='string'||typeof sheet.requestedCents!=='string'||!/^(0|[1-9]\d*)$/.test(sheet.requestedCents)||
    !editionDigest(result.sha256)||decision?.decision!=='approve'||b?.supplementId!==edition.supplementId||b.editionId!==edition.id||
    b.editionRevision!==edition.revision||b.editionSha256!==edition.sha256||b.sourceSha256!==edition.sourceSha256||
    b.reviewId!==decision.id||b.reviewSha256!==decision.sha256||await handoffReportHash(sheet)!==result.sha256)
    throw Error('The current approved cover sheet could not be verified.');
  return {sheet,sha256:result.sha256};
}
export function coverFields(sheet){
  return [['Carrier',sheet.carrier],['Claim reference',sheet.claimReference],['Job number',sheet.jobNumber],['Supplement',sheet.supplementTitle],
    ...(sheet.supplementReference?[['Supplement reference',sheet.supplementReference]]:[]),['Package edition',String(sheet.editionNumber)],
    ['Requested amount (USD)',signedDollars(sheet.requestedCents)]];
}
export function renderPrintCover(doc,sheet,message){
  renderFieldDocument(doc,'Carrier supplement cover sheet',coverFields(sheet),message);
}
