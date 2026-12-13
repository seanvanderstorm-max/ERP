import {validLinkedLocation} from './claim-roof-location.mjs';
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const cents=s=>typeof s==='string'&&/^(0|[1-9]\d{0,17})$/.test(s);
const revision=r=>Number.isSafeInteger(r)&&r>0;
function validLines(lines){
  if(!Array.isArray(lines)||lines.length>400)return false;
  const codes=new Set();
  return lines.every(line=>{
    if(!validLinkedLocation(line)||codes.has(line.code)||line.disposition!=='pursue_supplement'||
      !cents(line.differenceCents)||BigInt(line.differenceCents)<=0n||typeof line.note!=='string')return false;
    codes.add(line.code);return true;
  });
}
export const linkTotal=lines=>String(lines.reduce((sum,line)=>sum+BigInt(line.differenceCents),0n));
export function validWorksheetLinks(r,claim,supplement){
  return Boolean(r&&r.claimId===claim.id&&r.supplement?.id===supplement.id&&revision(r.supplement.revision)&&hash(r.supplement.sha256)&&
    cents(r.supplement.requestedCents)&&typeof r.supplement.status==='string'&&Number.isSafeInteger(r.revision)&&r.revision>=0&&
    Number.isSafeInteger(r.correctionRevision)&&r.correctionRevision>=0&&r.correctionRevision<=r.revision&&
    (r.worksheet===null||r.worksheet&&revision(r.worksheet.revision)&&hash(r.worksheet.sha256)&&
      ['prepared','approved','returned'].includes(r.worksheet.status)&&typeof r.worksheet.superseded==='boolean')&&cents(r.linkedCents)&&
    r.remainingCents===String(BigInt(r.supplement.requestedCents)-BigInt(r.linkedCents))&&validLines(r.eligibleLines)&&
    (!r.eligibleLines.length||r.supplement.status==='draft'&&r.worksheet?.status==='approved'&&!r.worksheet.superseded));
}
export function validWorksheetLinkEvent(e,claim,supplement){
  return Boolean(e&&e.claimId===claim.id&&e.jobId===claim.jobId&&e.branchId===claim.branchId&&e.supplement?.id===supplement.id&&
    revision(e.revision)&&hash(e.sha256)&&revision(e.supplement.revision)&&hash(e.supplement.sha256)&&revision(e.worksheet?.revision)&&
    hash(e.worksheet.sha256)&&cents(e.previouslyLinkedCents)&&validLines(e.lines)&&e.lines.length&&linkTotal(e.lines)===e.coveredCents);
}
export function validLinkReversal(e,original,claim,supplement){
  if(!e||!validWorksheetLinkEvent(original,claim,supplement)||e.claimId!==claim.id||e.jobId!==claim.jobId||e.branchId!==claim.branchId||
    e.linkId!==original.id||e.linkSha256!==original.sha256||e.linkRevision!==original.revision||
    e.supplement?.id!==supplement.id||!revision(e.supplement.revision)||!hash(e.supplement.sha256)||!hash(e.sha256)||
    !revision(e.afterLinkRevision)||e.afterLinkRevision<original.revision||!revision(e.correctionRevision)||
    typeof e.actor!=='string'||typeof e.createdAt!=='string'||typeof e.reason!=='string'||!e.reason.trim()||
    e.coveredCents!==original.coveredCents||!validLines(e.lines)||e.lines.length!==original.lines.length)return false;
  return e.lines.every((l,index)=>l.code===original.lines[index].code&&l.differenceCents===original.lines[index].differenceCents);
}
