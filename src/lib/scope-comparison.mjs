import {validStoredMeasurement,validStoredSourceLocator} from './carrier-estimate-form.mjs';
import {validStoredRate} from './claim-unit-rate.mjs';
import {validStoredWasteBasis} from './claim-waste-basis.mjs';
import {validMeasurementEvidence} from './claim-measurement-evidence.mjs';
import {validStoredInclusion} from './claim-scope-inclusion.mjs';
import {validReportedCashCheck,validStoredFinancialFacts} from './claim-line-financial-facts.mjs';
import {sameRowLocation,validRowLocation} from './claim-roof-location.mjs';
import {validReviewReasons} from './claim-scope-discrepancies.mjs';

const cents=value=>typeof value==='string'&&/^(0|[1-9]\d{0,17})$/.test(value);
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

function validSource(source,subtotal){
  return source===null?subtotal===null:Boolean(source&&digest(source.sha256)&&Number.isSafeInteger(source.revision)&&
    source.revision>0&&typeof source.sourceReference==='string'&&typeof source.estimateDate==='string'&&cents(subtotal));
}
function validLine(line,row){
  return line===null||Boolean(line&&sameRowLocation(row,line)&&typeof line.description==='string'&&cents(line.amountCents)&&validStoredMeasurement(line)&&
    validStoredRate(line)&&validStoredWasteBasis(line)&&validStoredSourceLocator(line)&&
    (line.measurementEvidence===undefined||validMeasurementEvidence(line.measurementEvidence))&&validStoredInclusion(line)&&validStoredFinancialFacts(line));
}

function thousandths(quantity){
  const [whole,fraction='']=quantity.split('.');
  return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
}

function fromThousandths(value){
  const magnitude=value<0n?-value:value;
  const decimal=String(magnitude%1000n).padStart(3,'0').replace(/0+$/,'');
  return (value<0n?'-':'')+String(magnitude/1000n)+(decimal?'.'+decimal:'');
}

function validQuantityVariance({carrier,contractor,quantityVariance}){
  if(!carrier?.quantity||!contractor?.quantity||carrier.unit!==contractor.unit)return quantityVariance==null;
  if(quantityVariance?.unit!==carrier.unit||typeof quantityVariance.quantity!=='string')return false;
  const change=thousandths(contractor.quantity)-thousandths(carrier.quantity);
  return quantityVariance.quantity===fromThousandths(change);
}

export function quantityDifferenceLabel(variance){
  if(!variance)return '—';
  const {quantity,unit}=variance;
  const display=quantity.startsWith('-')?'−'+quantity.slice(1):quantity==='0'?'0':'+'+quantity;
  return display+' '+unit;
}

export function mixedRoofArea({carrier,contractor}){
  return Boolean(carrier?.quantity&&contractor?.quantity&&
    ((carrier.unit==='SQ'&&contractor.unit==='SF')||(carrier.unit==='SF'&&contractor.unit==='SQ')));
}

export function displayQuantityComparison(row,convertArea){
  if(row.quantityVariance)return quantityDifferenceLabel(row.quantityVariance);
  const {carrier,contractor}=row;
  if(!carrier?.quantity||!contractor?.quantity)return 'Missing measurement';
  if(!mixedRoofArea(row))return 'Incompatible units';
  if(!convertArea)return 'Conversion available';
  const squareFeet=line=>thousandths(line.quantity)*(line.unit==='SQ'?100n:1n);
  return quantityDifferenceLabel({quantity:fromThousandths(squareFeet(contractor)-squareFeet(carrier)),unit:'SF'});
}
export function validScopeComparison(report,claim){
  if(!report||report.claimId!==claim.id||report.jobId!==claim.jobId||report.branchId!==claim.branchId||
    !digest(report.claimSha256)||report.financialEffect!=='none'||!Array.isArray(report.lines)||
    !validSource(report.carrier,report.carrierSubtotalCents)||!validSource(report.contractor,report.contractorSubtotalCents))return false;
  if(!report.carrier||!report.contractor)return report.lines.length===0&&report.differenceCents===null;
  if(!report.lines.length||report.lines.length>400)return false;
  const codes=new Set();
  let carrier=0n,contractor=0n;
  for(const line of report.lines){
    if(!validRowLocation(line)||codes.has(line.code)||(!line.carrier&&!line.contractor)||
      !validLine(line.carrier,line)||!validLine(line.contractor,line)||!validQuantityVariance(line)||!validReportedCashCheck(line)||!validReviewReasons(line))return false;
    codes.add(line.code);
    const expected=line.carrier?(line.contractor?'matched':'carrier_only'):'contractor_only';
    const a=BigInt(line.carrier?.amountCents??0),b=BigInt(line.contractor?.amountCents??0);
    if(expected!==line.status||line.differenceCents!==String(b-a))return false;
    carrier+=a;contractor+=b;
  }
  return String(carrier)===report.carrierSubtotalCents&&String(contractor)===report.contractorSubtotalCents&&
    String(contractor-carrier)===report.differenceCents;
}

