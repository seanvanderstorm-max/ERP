import {dollarsToCents,centsToDollars} from './supplement-format.mjs';

export const statementFields=[
  ['rcvCents','Replacement cost value (RCV)'],['statedAcvCents','Stated actual cash value (ACV)'],
  ['recoverableDepreciationCents','Recoverable depreciation'],['nonrecoverableDepreciationCents','Nonrecoverable depreciation'],
  ['deductibleCents','Deductible'],['statedPriorPaymentsCents','Stated prior payments']
];
export function statementForm(event){
  return {sourceReference:event?.sourceReference??'',estimateDate:event?.statementDate??'',
    ...Object.fromEntries(statementFields.map(([field])=>[field,event?.[field]==null?'':centsToDollars(event[field])]))};
}
export function statementAmounts(draft){
  const amounts={};
  for(const [field,label] of statementFields){
    const entry=draft[field]?.trim();
    if(!entry){amounts[field]=null;continue;}
    try{amounts[field]=dollarsToCents(entry);}catch{throw Error(label+' needs a nonnegative dollar amount with up to two decimal places.');}
    if(amounts[field].length>15)throw Error(label+' exceeds the amount allowed per field.');
  }
  if(Object.values(amounts).every(v=>v===null))throw Error('Enter at least one amount from the statement. An explicit zero is accepted.');
  return amounts;
}
export function statementArithmetic(amounts){
  const {rcvCents,statedAcvCents,recoverableDepreciationCents,nonrecoverableDepreciationCents}=amounts;
  if([rcvCents,statedAcvCents,recoverableDepreciationCents,nonrecoverableDepreciationCents].some(v=>v===null))return {status:'unknown',differenceCents:null};
  const difference=BigInt(rcvCents)-BigInt(recoverableDepreciationCents)-BigInt(nonrecoverableDepreciationCents)-BigInt(statedAcvCents);
  return {status:difference===0n?'matches':'difference',differenceCents:String(difference)};
}
export function validStatement(event){
  if(typeof event.statementDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(event.statementDate)||!event.arithmeticCheck||
    !statementFields.every(([f])=>event[f]===null||typeof event[f]==='string'&&/^(0|[1-9]\d{0,14})$/.test(event[f]))||
    statementFields.every(([f])=>event[f]===null))return false;
  const expected=statementArithmetic(event);
  return expected.status===event.arithmeticCheck.status&&expected.differenceCents===event.arithmeticCheck.differenceCents;
}
