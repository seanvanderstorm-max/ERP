import {ApiError} from '../domain/errors.js';

export const statementAmounts=['rcvCents','statedAcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','deductibleCents','statedPriorPaymentsCents'] as const;
type Amounts={ [K in typeof statementAmounts[number]]:string|null };
const cashValueFields=['rcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','statedAcvCents'] as const;
type CashInputs=Partial<Pick<Amounts,typeof cashValueFields[number]>>;
export function cashValueBridge(source:CashInputs){
  const missing=cashValueFields.filter(key=>source[key]==null);
  if(missing.length)return {status:'unknown',differenceCents:null,missing};
  const difference=BigInt(source.rcvCents!)-BigInt(source.recoverableDepreciationCents!)-
    BigInt(source.nonrecoverableDepreciationCents!)-BigInt(source.statedAcvCents!);
  return {status:difference===0n?'matches':'difference',differenceCents:String(difference),missing};
}
export function statementFacts(input:Record<string,unknown>){
  const amounts={} as Amounts;
  for(const name of statementAmounts){
    const value=input[name];
    if(value!==null&&(typeof value!=='string'||!/^(0|[1-9]\d{0,14})$/.test(value)))
      throw new ApiError('INVALID_REQUEST',400,'Enter a nonnegative whole-cent amount or leave the statement field blank.');
    amounts[name]=value;
  }
  if(statementAmounts.every(name=>amounts[name]===null))throw new ApiError('INVALID_REQUEST',400,'Enter at least one amount shown on the statement.');
  const {status,differenceCents}=cashValueBridge(amounts);
  return {amounts,arithmeticCheck:{status,differenceCents}};
}
