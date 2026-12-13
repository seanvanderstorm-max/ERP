import {exact,estimateText} from '../estimates/calculation.js';
import {ApiError} from '../domain/errors.js';
import type {V} from '../material-receipts/calculation.js';

const roles=['carrier','homeowner','other'];
const stages=['unknown','reported_received','reported_held','reported_deposited','reported_available','reported_reconciled'];
export function normalizeReceiptPayer(payer:V) {
  exact(payer,['role','name','fundsStage']);
  if(!roles.includes(payer.role)||!stages.includes(payer.fundsStage))
    throw new ApiError('INVALID_CASH_PAYER',400,'Select a supported payer role and reported funds stage');
  const name=estimateText(payer.name,200,true);
  if(/[\x00-\x1f\x7f]/.test(name))throw new ApiError('INVALID_CASH_PAYER',400,'Use a single-line payer name');
  return {role:payer.role as string,name,fundsStage:payer.fundsStage as string};
}
const restricted=(payer:V|undefined)=>payer?.fundsStage==='unknown'||payer?.fundsStage==='reported_held';
export function requireUsablePayerStage(data:V) {
  if(restricted(data.payer))throw new ApiError('CASH_FUNDS_RESTRICTED',409,'Review the reported hold or unknown funds stage before using this receipt');
}
export function assertReceiptPayerCorrection(draft:V,effective:V|undefined,next:V,reserved:boolean){
  if((draft.payer||effective?.payer)&&!next.payer)
    throw new ApiError('CASH_PAYER_RETAINED',409,'Retain the recorded payer and funds stage');
  if(!reserved||!effective)return;
  if(effective.payer?.role!==next.payer?.role||effective.payer?.name!==next.payer?.name||
     restricted(effective.payer)!==restricted(next.payer))
    throw new ApiError('CASH_PAYER_RESERVED',409,'Accepted allocations retain their original payer and funds eligibility');
}
