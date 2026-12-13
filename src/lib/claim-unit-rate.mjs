import {estimateUnits} from './claim-measurement-units.mjs';

export function enteredRate(row,label){
  const usd=(row.unitRateUsd??'').trim(),unit=row.rateUnit??'';
  if(!usd&&!unit)return {};
  if(!usd||!estimateUnits.some(([code])=>code===unit))throw Error(label+' needs both the unit rate and its pricing unit.');
  if(!/^(?:0|[1-9]\d{0,10})(?:\.\d{1,4})?$/.test(usd))
    throw Error(label+' needs a nonnegative unit rate with up to 11 whole digits and four decimal places.');
  const [whole,fraction='']=usd.split('.');
  const significant=fraction.replace(/0+$/,'');
  return {unitRateUsd:significant?whole+'.'+significant:whole,rateUnit:unit};
}

export function validStoredRate(row){
  if(row.unitRateUsd===undefined&&row.rateUnit===undefined)return true;
  if(typeof row.unitRateUsd!=='string'||typeof row.rateUnit!=='string')return false;
  try{return enteredRate(row,'Line').unitRateUsd===row.unitRateUsd;}catch{return false;}
}

function scaledRate(decimal){
  const [whole,fraction='']=decimal.split('.');
  return BigInt(whole)*10000n+BigInt(fraction.padEnd(4,'0'));
}

function price(magnitude,unit){
  const decimal=String(magnitude%10000n).padStart(4,'0').replace(/0+$/,'').padEnd(2,'0');
  return '$'+String(magnitude/10000n)+'.'+decimal+'/'+unit;
}

export function formatSourceRate(line){
  if(line?.unitRateUsd===undefined)return '';
  return price(scaledRate(line.unitRateUsd),line.rateUnit);
}

export function rateDifferenceLabel({carrier,contractor}){
  if(carrier?.unitRateUsd===undefined||contractor?.unitRateUsd===undefined)return 'Rate not stated';
  if(carrier.rateUnit!==contractor.rateUnit)return 'Different rate units';
  const difference=scaledRate(contractor.unitRateUsd)-scaledRate(carrier.unitRateUsd);
  if(difference<0n)return '−'+price(-difference,carrier.rateUnit);
  return (difference>0n?'+':'')+price(difference,carrier.rateUnit);
}
