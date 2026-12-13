import {validStoredMeasurement,validStoredSourceLocator} from './carrier-estimate-form.mjs';
import {validStoredRate} from './claim-unit-rate.mjs';
import {validStoredWasteBasis} from './claim-waste-basis.mjs';
import {validMeasurementEvidence} from './claim-measurement-evidence.mjs';
import {scopeLineKey,validStoredRoofLocation} from './claim-roof-location.mjs';
import {validStoredInclusion} from './claim-scope-inclusion.mjs';
import {validStoredFinancialFacts,taxInputs,depreciationInputs,cashValueInputs} from './claim-line-financial-facts.mjs';

export const editionFields={code:'Line code',description:'Description',roofLocation:'Roof location',amountCents:'Amount',
  quantity:'Quantity',unit:'Unit',unitRateUsd:'Unit rate',rateUnit:'Rate unit',measuredQuantity:'Measured quantity',measuredUnit:'Measured unit',
  purchaseQuantity:'Purchase quantity',purchaseUnit:'Purchase unit',wasteBasis:'Waste basis',sourceLocator:'Source locator',
  measurementEvidence:'Reviewed measurement',scopeStatus:'Scope inclusion',scopeReason:'Inclusion or exclusion reason',taxBasis:'Tax basis',
  ...Object.fromEntries([...taxInputs,...depreciationInputs,...cashValueInputs].map(([,field,label])=>[field,label]))};
const unsigned=value=>typeof value==='string'&&/^(0|[1-9]\d{0,17})$/.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function validEstimateLine(l){
  return Boolean(l&&typeof l.code==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(l.code)&&typeof l.description==='string'&&
    unsigned(l.amountCents)&&validStoredMeasurement(l)&&validStoredRate(l)&&validStoredWasteBasis(l)&&validStoredSourceLocator(l)&&
    (l.measurementEvidence===undefined||validMeasurementEvidence(l.measurementEvidence))&&validStoredInclusion(l)&&validStoredFinancialFacts(l)&&validStoredRoofLocation(l));
}
export function differentEditionFields(before,after){
  return Object.keys(editionFields).filter(field=>{
    const a=before[field],b=after[field];
    if(field==='measurementEvidence'&&a&&b)return ['takeoffId','versionId','revision','sha256'].some(k=>a[k]!==b[k]);
    return a!==b;
  });
}
export function editionPair(earlier,later,latest){
  const numbers=[earlier,later].map(v=>typeof v==='string'&&/^[1-9]\d{0,9}$/.test(v)?Number(v):NaN);
  if(!(numbers[0]<numbers[1]&&numbers[1]<=latest))throw Error('Choose two saved revisions with the earlier revision first.');
  return numbers;
}
function pin(value,revision){
  return value?.revision===revision&&typeof value.id==='string'&&hash(value.sha256)&&typeof value.sourceReference==='string'&&
    typeof value.estimateDate==='string';
}
export function validEditionComparison(data,claim,kind,earlier,later){
  if(!data||data.claimId!==claim.id||data.jobId!==claim.jobId||data.branchId!==claim.branchId||data.kind!==kind||data.financialEffect!=='none'||
    !pin(data.from,earlier)||!pin(data.to,later)||!unsigned(data.fromSubtotalCents)||!unsigned(data.toSubtotalCents)||
    data.differenceCents!==String(BigInt(data.toSubtotalCents)-BigInt(data.fromSubtotalCents))||!Array.isArray(data.lines)||data.lines.length>400)return false;
  const seen=new Set();let beforeSum=0n,afterSum=0n;
  for(const row of data.lines){
    if(!row||typeof row.key!=='string'||seen.has(row.key)||!Array.isArray(row.changedFields)||row.before===null&&row.after===null)return false;
    seen.add(row.key);
    for(const side of [row.before,row.after]){
      if(side!==null&&(!validEstimateLine(side)||scopeLineKey(side.code,side.roofLocation)!==row.key))return false;
    }
    const fields=row.before&&row.after?differentEditionFields(row.before,row.after):[];
    const status=!row.before?'added':!row.after?'removed':fields.length?'changed':'unchanged';
    if(row.status!==status||row.changedFields.length!==fields.length||!fields.every(f=>row.changedFields.includes(f)))return false;
    beforeSum+=BigInt(row.before?.amountCents??0);afterSum+=BigInt(row.after?.amountCents??0);
  }
  return String(beforeSum)===data.fromSubtotalCents&&String(afterSum)===data.toSubtotalCents;
}
