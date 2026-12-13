import {centsToDollars,dollarsToCents} from './supplement-format.mjs';
import {signedDollars} from './progress-retainage.mjs';
import {statementArithmetic} from './carrier-statement-form.mjs';

export const taxInputs=[
  ['taxAmount','taxCents','Stated tax'],
  ['taxableAmount','taxBasisCents','Taxable amount']
];
export const depreciationInputs=[
  ['recoverableAmount','recoverableDepreciationCents','Recoverable depreciation'],
  ['nonrecoverableAmount','nonrecoverableDepreciationCents','Nonrecoverable depreciation']
];
export const cashValueInputs=[
  ['replacementCost','rcvCents','Replacement cost value'],
  ['actualCashValue','statedAcvCents','Stated actual cash value']
];
const financialInputs=[...taxInputs,...depreciationInputs,...cashValueInputs];
export const cashValueKeys=['rcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','statedAcvCents'];
export const cashValueNames=Object.fromEntries([...cashValueInputs,...depreciationInputs].map(([,key,name])=>[key,name.toLowerCase()]));

export function financialDraft(line){
  return Object.fromEntries(financialInputs.map(([draft,stored])=>[draft,line[stored]===undefined?'':centsToDollars(line[stored])])
    .concat([['taxBasis',line.taxBasis??'']]));
}
export function enteredFinancialFacts(row,label){
  const fields={};
  for(const [draft,stored,name] of financialInputs){
    const value=(row[draft]??'').trim();
    if(!value)continue;
    try{fields[stored]=dollarsToCents(value);}catch{throw Error(label+' needs a nonnegative '+name.toLowerCase()+' with up to two decimal places.');}
    if(fields[stored].length>15)throw Error(label+' '+name.toLowerCase()+' exceeds the allowed range.');
  }
  const basis=row.taxBasis??'';
  if(typeof basis!=='string'||basis.trim().length>200||/[\x00-\x1f\x7f]/.test(basis))throw Error(label+' needs a single-line tax basis of up to 200 characters.');
  if(basis.trim())fields.taxBasis=basis.trim();
  return fields;
}
export function validStoredFinancialFacts(line){
  return financialInputs.every(([,key])=>line[key]===undefined||(typeof line[key]==='string'&&/^(0|[1-9]\d{0,14})$/.test(line[key])))&&
    (line.taxBasis===undefined||(typeof line.taxBasis==='string'&&line.taxBasis.trim()===line.taxBasis&&line.taxBasis.length>0&&
      line.taxBasis.length<=200&&!/[\x00-\x1f\x7f]/.test(line.taxBasis)));
}
export const hasTaxFacts=line=>Boolean(line&&(line.taxCents!==undefined||line.taxBasisCents!==undefined||line.taxBasis!==undefined));
export const hasDepreciation=line=>Boolean(line&&depreciationInputs.some(([,key])=>line[key]!==undefined));
export const hasCashValueFacts=line=>Boolean(line&&cashValueKeys.some(key=>line[key]!==undefined));
export function lineCashValueCheck(line){
  if(!line)return null;
  const missing=cashValueKeys.filter(key=>line[key]===undefined);
  return {...statementArithmetic(Object.fromEntries(cashValueKeys.map(key=>[key,line[key]??null]))),missing};
}
export function validReportedCashCheck(row){
  const result=row.cashValueCheck;
  if(result===undefined)return !hasCashValueFacts(row.carrier)&&!hasCashValueFacts(row.contractor);
  if(!result||typeof result!=='object')return false;
  return ['carrier','contractor'].every(side=>{
    const expected=lineCashValueCheck(row[side]),actual=result[side];
    return expected===null?actual===null:Boolean(actual&&actual.status===expected.status&&actual.differenceCents===expected.differenceCents&&
      Array.isArray(actual.missing)&&actual.missing.length===expected.missing.length&&actual.missing.every((key,i)=>key===expected.missing[i]));
  });
}
export function sourceDifference(carrier,contractor){
  const difference=BigInt(contractor)-BigInt(carrier);
  return difference===0n?'$0.00':(difference>0n?'+':'−')+signedDollars(String(difference>0n?difference:-difference));
}
