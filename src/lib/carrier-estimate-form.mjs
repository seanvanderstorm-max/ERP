import {dollarsToCents} from './supplement-format.mjs';
import {enteredRate} from './claim-unit-rate.mjs';
import {enteredMeasurement} from './claim-measurement-units.mjs';
import {enteredWasteBasis} from './claim-waste-basis.mjs';
import {measurementPin} from './claim-measurement-evidence.mjs';
import {enteredScopeInclusion} from './claim-scope-inclusion.mjs';
import {enteredFinancialFacts} from './claim-line-financial-facts.mjs';
import {enteredRoofLocation,scopeLineKey} from './claim-roof-location.mjs';
export {estimateUnits,validStoredMeasurement} from './claim-measurement-units.mjs';

export function validStoredSourceLocator({sourceLocator}){
  return sourceLocator===undefined||(typeof sourceLocator==='string'&&sourceLocator.length>0&&sourceLocator.length<=200&&
    sourceLocator.trim()===sourceLocator&&!/[\x00-\x1f\x7f]/.test(sourceLocator));
}

export function carrierEstimateLines(rows){
  if(!rows.length||rows.length>200)throw Error('Enter between 1 and 200 estimate lines.');
  const keys=new Set(),unlocated=new Set(),codes=new Set();
  let total=0n;
  const lines=rows.map((row,index)=>{
    const code=row.code.trim().toUpperCase(),description=row.description.trim();
    const line='Line '+(index+1);
    if(!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(code))throw Error(line+' needs a code starting with a letter or number. Periods, underscores and hyphens can follow.');
    const location=enteredRoofLocation(row,line),key=scopeLineKey(code,location.roofLocation);
    if(keys.has(key)||unlocated.has(code)||(!location.roofLocation&&codes.has(code)))
      throw Error(line+' repeats code '+code+'. Give each occurrence a distinct roof location.');
    if(!description||description.length>400)throw Error(line+' needs a description of up to 400 characters.');
    let amountCents;
    try{amountCents=dollarsToCents(row.amount.trim());}catch{throw Error(line+' needs a dollar amount with up to two decimal places.');}
    if(amountCents.length>15)throw Error(line+' amount exceeds the allowed range.');
    const locator=row.sourceLocator??'';
    if(typeof locator!=='string'||/[\x00-\x1f\x7f]/.test(locator)||locator.trim().length>200)
      throw Error(line+' needs a source locator of up to 200 characters on a single line.');
    const sourceLocator=locator.trim();
    codes.add(code);keys.add(key);if(!location.roofLocation)unlocated.add(code);total+=BigInt(amountCents);
    return {code,description,amountCents,...enteredMeasurement(row,line),...enteredRate(row,line),...enteredWasteBasis(row,line),
      ...(sourceLocator?{sourceLocator}:{}),...(row.measurementEvidence===undefined?{}:{measurementEvidence:measurementPin(row.measurementEvidence)}),
      ...enteredScopeInclusion(row,line),...enteredFinancialFacts(row,line),...location};
  });
  return {lines,subtotalCents:String(total)};
}
