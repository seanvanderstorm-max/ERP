import {centsToDollars,dollarsToCents} from './supplement-format.mjs';

const validBps=n=>Number.isInteger(n)&&n>=0&&n<=10000;
const hold=(amount,bps)=>(BigInt(amount)*BigInt(bps)+5000n)/10000n;
function categoryHolds(work,stock,{installedBps,storedBps}){
  const installed=hold(work,installedBps);
  // With a common rate, a transfer between categories must conserve the rounded total.
  const stored=installedBps===storedBps?hold(BigInt(work)+BigInt(stock),installedBps)-installed:hold(stock,storedBps);
  return {installed,stored};
}

const cents=value=>typeof value==='string'&&/^(0|[1-9]\d{0,17})$/.test(value);

// A release is a contract-level credit. Apply it to installed hold first and
// carry any unused credit through later changes in the mix of work and storage.
function outstanding(work,stock,rates,credit){
  const formula=categoryHolds(work,stock,rates);
  const applied=credit<formula.installed?credit:formula.installed;
  const remainder=credit-applied;
  return {installed:formula.installed-applied,stored:remainder>=formula.stored?0n:formula.stored-remainder};
}

export function readRate(percent){
  try{
    const bps=Number(dollarsToCents(percent));
    return validBps(bps)?bps:null;
  }catch{return null;}
}
export function displayRate(bps){
  if(!validBps(bps))throw Error('Invalid retainage rate');
  return centsToDollars(String(bps)).replace(/0+$/,'').replace(/\.$/,'');
}
export function signedDollars(cents){
  const n=BigInt(cents);
  return (n<0n?'−$':'$')+centsToDollars(String(n<0n?-n:n));
}

// Calculate on the cumulative application rather than rounding every schedule line.
export function retainageAmounts(totals,rates,previous,releasedToDateCents=previous?.releasedToDateCents??'0'){
  const {installedBps,storedBps}=rates;
  if(!validBps(installedBps)||!validBps(storedBps))throw Error('Invalid retainage rate');
  const previousInstalledHeldCents=previous?.installedHeldCents??'0',previousStoredHeldCents=previous?.storedHeldCents??'0';
  const {installed,stored}=outstanding(totals.installedCents,totals.storedCents,rates,BigInt(releasedToDateCents));
  const total=installed+stored,change=total-BigInt(previousInstalledHeldCents)-BigInt(previousStoredHeldCents);
  return {installedBps,storedBps,previousInstalledHeldCents,previousStoredHeldCents,
    installedHeldCents:String(installed),storedHeldCents:String(stored),totalHeldCents:String(total),
    changeHeldCents:String(change),currentNetCents:String(BigInt(totals.currentCents)-change),netToDateCents:String(BigInt(totals.toDateCents)-total),
    ...(releasedToDateCents!=='0'?{releasedToDateCents}:{})};
}

export function openingHold(totals,rates){
  const {installed,stored}=categoryHolds(totals.previousInstalledCents,totals.previousStoredCents,rates);
  return installed+stored;
}

export function previewRelease(value,openingHeld,limit=openingHeld){
  try{
    const amount=dollarsToCents(value);
    if(!cents(amount)||amount==='0'||!cents(openingHeld)||!cents(limit)||BigInt(limit)>BigInt(openingHeld)||BigInt(amount)>BigInt(limit))return null;
    return {amountCents:amount,remainingCents:String(BigInt(openingHeld)-BigInt(amount))};
  }catch{return null;}
}

export function validRecordedRelease(totals,r,release){
  if(!r||!release||!validBps(r.installedBps)||!validBps(r.storedBps)||r.acknowledgedPriorBalance!==false)return false;
  if(![release.condition,release.authorityReference].every(v=>typeof v==='string'&&v.trim().length>0&&v.length<=200))return false;
  if(![release.amountCents,release.previousReleasedCents,release.releasedToDateCents,release.formulaHeldCents,
    totals.installedCents,totals.toDateCents].every(cents)||release.amountCents==='0')return false;
  if(![totals.storedCents,totals.remainingCents].every(cents)||totals.currentCents!=='0'||totals.previousStoredCents!==totals.storedCents||
    totals.storedInstalledCents!=='0'||BigInt(totals.installedCents)+BigInt(totals.storedCents)!==BigInt(totals.toDateCents)||
    totals.previousInstalledCents!==totals.installedCents)return false;
  const amount=BigInt(release.amountCents),previous=BigInt(release.previousReleasedCents);
  const {installed,stored}=categoryHolds(totals.installedCents,totals.storedCents,r);
  const formula=installed+stored,released=amount+previous;
  const closing=formula-released;
  const openJob=totals.remainingCents!=='0'||totals.storedCents!=='0';
  if(openJob&&(!Object.hasOwn(r,'releasedToDateCents')||closing===0n))return false;
  if(Object.hasOwn(r,'releasedToDateCents')&&r.releasedToDateCents!==String(released))return false;
  const before=outstanding(totals.installedCents,totals.storedCents,r,previous);
  const after=outstanding(totals.installedCents,totals.storedCents,r,released);
  return closing>=0n&&String(formula)===release.formulaHeldCents&&String(released)===release.releasedToDateCents&&
    r.previousStoredHeldCents===String(before.stored)&&r.storedHeldCents===String(after.stored)&&r.previousInstalledHeldCents===String(before.installed)&&
    r.totalHeldCents===String(closing)&&r.installedHeldCents===String(after.installed)&&r.changeHeldCents===String(-amount)&&
    r.currentNetCents===release.amountCents&&r.netToDateCents===String(BigInt(totals.toDateCents)-closing);
}

export function validRecordedRetainage(totals,r){
  if(!r||!validBps(r.installedBps)||!validBps(r.storedBps)||typeof r.acknowledgedPriorBalance!=='boolean')return false;
  if(![r.previousInstalledHeldCents,r.previousStoredHeldCents].every(n=>typeof n==='string'&&/^(0|[1-9]\d{0,17})$/.test(n)))return false;
  if(!['installedCents','storedCents','previousInstalledCents','previousStoredCents','currentCents','toDateCents'].every(k=>typeof totals[k]==='string'&&/^(0|[1-9]\d{0,17})$/.test(totals[k])))return false;
  const credit=Object.hasOwn(r,'releasedToDateCents')?r.releasedToDateCents:'0';
  if(!cents(credit)||r.acknowledgedPriorBalance&&credit!=='0')return false;
  const opening=outstanding(totals.previousInstalledCents,totals.previousStoredCents,r,BigInt(credit));
  const previous=r.acknowledgedPriorBalance?null:{installedHeldCents:String(opening.installed),storedHeldCents:String(opening.stored)};
  if(r.acknowledgedPriorBalance&&openingHold(totals,r)===0n)return false;
  const result=retainageAmounts(totals,r,previous,credit);
  return Object.keys(result).every(k=>result[k]===r[k]);
}
