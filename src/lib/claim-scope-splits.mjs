import {validCandidate,validMatchHistory,validPin} from './claim-scope-matches.mjs';
import {scopeLineLabel} from './claim-roof-location.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {signedDollars} from './progress-retainage.mjs';

const cents=value=>typeof value==='string'&&/^(0|[1-9]\d{0,17})$/.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const positive=value=>cents(value)&&value!=='0';
function validCapacity(c){
  return validCandidate(c)&&cents(c.usedCents)&&cents(c.remainingCents)&&BigInt(c.usedCents)+BigInt(c.remainingCents)===BigInt(c.line.amountCents);
}
export function validSplit(s){
  if(!s||typeof s.id!=='string'||!Number.isSafeInteger(s.revision)||s.revision<1||!hash(s.sha256)||
    !validCandidate(s.carrier)||!validPin(s.carrierSource)||!validPin(s.contractorSource)||typeof s.basis!=='string'||
    typeof s.reviewedBy!=='string'||typeof s.reviewedAt!=='string'||!['active','stale','withdrawn'].includes(s.status)||
    (s.status==='withdrawn'?(!s.withdrawal||typeof s.withdrawal.basis!=='string'||!hash(s.withdrawal.sha256)):s.withdrawal!==null)||
    !Array.isArray(s.allocations)||!s.allocations.length||s.allocations.length>200)return false;
  let carrier=0n,contractor=0n;const used=new Set();
  for(const allocation of s.allocations){
    if(!validCandidate(allocation?.contractor)||used.has(allocation.contractor.key)||!positive(allocation.carrierCents)||!positive(allocation.contractorCents)||
      BigInt(allocation.contractorCents)>BigInt(allocation.contractor.line.amountCents))return false;
    used.add(allocation.contractor.key);carrier+=BigInt(allocation.carrierCents);contractor+=BigInt(allocation.contractorCents);
  }
  return carrier<=BigInt(s.carrier.line.amountCents)&&String(carrier)===s.carrierTotalCents&&String(contractor)===s.contractorTotalCents&&String(contractor-carrier)===s.differenceCents;
}
export const validSplitHistory=(p,b)=>validMatchHistory(p,b,validSplit);
export function validSplitReport(r){
  return Boolean(r&&Number.isSafeInteger(r.revision)&&r.revision>=0&&(r.revision===0?r.sha256===null:hash(r.sha256))&&
    [r.carrier,r.contractor].every(s=>s===null||validPin(s))&&['carrierCandidates','contractorCandidates'].every(k=>
      Array.isArray(r[k])&&r[k].every(validCapacity)&&new Set(r[k].map(c=>c.key)).size===r[k].length)&&
    Array.isArray(r.splits)&&r.splits.every(s=>validSplit(s)&&s.status==='active'));
}
export function splitAmounts(carrier,contractors,rows){
  if(!carrier||!rows.length||rows.some(row=>!row.contractorKey||!row.carrierAmount.trim()||!row.contractorAmount.trim()))return {incomplete:true};
  const seen=new Set(),allocations=[];let total=0n;
  for(const row of rows){
    const contractor=contractors.find(c=>c.key===row.contractorKey);
    if(!contractor)return {error:'Refresh to select an available contractor line.'};
    if(seen.has(contractor.key))return {error:'Select each contractor line once.'};
    seen.add(contractor.key);
    let carrierCents,contractorCents;
    try{carrierCents=dollarsToCents(row.carrierAmount.trim());contractorCents=dollarsToCents(row.contractorAmount.trim());}
    catch{return {error:'Enter positive dollar portions with up to two decimal places.'};}
    if(!positive(carrierCents)||!positive(contractorCents))return {error:'Enter positive amounts for both portions.'};
    if(BigInt(contractorCents)>BigInt(contractor.remainingCents))return {error:'Contractor portion exceeds the remaining '+signedDollars(contractor.remainingCents)+' for '+scopeLineLabel(contractor.line)+'.'};
    total+=BigInt(carrierCents);allocations.push({contractorKey:contractor.key,carrierCents,contractorCents});
  }
  if(total>BigInt(carrier.remainingCents))return {error:'Carrier portions exceed the remaining '+signedDollars(carrier.remainingCents)+'.'};
  return {allocations,remainingCents:String(BigInt(carrier.remainingCents)-total)};
}
