import {dollarsToCents} from './supplement-format.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

export const checkKinds={mortgage_held:'Mortgage-held check',joint_check:'Joint check'};
export const checkStates={held:'Held',partially_released:'Partially released',fully_released:'Fully released'};
const cents=s=>typeof s==='string'&&/^(0|[1-9]\d{0,14})$/.test(s);
const text=v=>typeof v==='string'&&v.trim().length>0;
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export function positiveDollars(input){
  const value=dollarsToCents(input.trim());
  if(value==='0'||value.length>15)throw Error('Enter a positive amount within the 15-digit cents limit.');
  return value;
}
export function validHeldCheck(e,claim){
  if(!e||e.claimId!==claim.id||e.jobId!==claim.jobId||e.branchId!==claim.branchId||!text(e.checkId)||!hash(e.sha256)||
    !hash(e.claimSha256)||!Number.isInteger(e.revision)||e.revision<1||!Object.hasOwn(checkKinds,e.kind)||
    !text(e.checkReference)||!text(e.holder)||!text(e.checkSourceReference)||!text(e.checkDate)||
    ![e.faceCents,e.releasedCents,e.remainingCents].every(cents)||e.faceCents==='0')return false;
  const face=BigInt(e.faceCents),released=BigInt(e.releasedCents);
  if(face-released!==BigInt(e.remainingCents)||e.status!==(released===0n?'held':released===face?'fully_released':'partially_released'))return false;
  if(e.action==='register')return e.revision===1&&e.previousSha256===null&&e.release===null&&released===0n;
  const r=e.release;
  return Boolean(e.action==='release'&&e.revision>1&&hash(e.previousSha256)&&r&&text(r.releaseReference)&&text(r.sourceReference)&&
    text(r.releaseDate)&&r.releaseDate>=e.checkDate&&cents(r.amountCents)&&r.amountCents!=='0'&&BigInt(r.amountCents)<=released&&
    (!Object.hasOwn(r,'learnedDate')||validDueDate(r.learnedDate)&&r.learnedDate>=r.releaseDate&&Number.isFinite(Date.parse(e.createdAt))&&r.learnedDate<=submissionCalendarDate(e.createdAt,'America/Chicago')));
}
