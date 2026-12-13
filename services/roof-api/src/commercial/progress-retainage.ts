import {ApiError} from '../domain/errors.js';
import {estimateText,exact} from '../estimates/calculation.js';

type Fields=Record<string,unknown>;
type Rates={installedBps:number;storedBps:number};
type Held=Rates&{
  acknowledgedPriorBalance:boolean;
  releasedToDateCents?:string;
  previousInstalledHeldCents:string;previousStoredHeldCents:string;
  installedHeldCents:string;storedHeldCents:string;totalHeldCents:string;
  changeHeldCents:string;currentNetCents:string;netToDateCents:string;
};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('PROGRESS_INTEGRITY',503,'Retained application amounts could not be verified');};
const object=(v:unknown):v is Fields=>!!v&&typeof v==='object'&&!Array.isArray(v);
const rate=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=10000;
const rates=(v:unknown):v is Rates&Fields=>object(v)&&rate(v.installedBps)&&rate(v.storedBps);
const amount=(v:unknown):bigint=>typeof v==='string'&&/^(0|[1-9]\d{0,17})$/.test(v)?BigInt(v):corrupt();
const hold=(value:bigint,bps:number)=>(value*BigInt(bps)+5000n)/10000n;

function categoryHolds(installed:bigint,stored:bigint,terms:Rates){
  const installedHeld=hold(installed,terms.installedBps);
  // With a common rate, transferring stock to work cannot change the total.
  // Allocate the installed share first and give storage the rounding remainder.
  const storedHeld=terms.installedBps===terms.storedBps
    ?hold(installed+stored,terms.installedBps)-installedHeld
    :hold(stored,terms.storedBps);
  return {installedHeld,storedHeld};
}

// A reviewed release is a contract-wide credit. A change in the work/storage
// mix can lower the formula hold below the credit; preserve the unused credit.
function outstanding(holds:ReturnType<typeof categoryHolds>,credit:bigint){
  const installedOffset=credit<holds.installedHeld?credit:holds.installedHeld;
  const rest=credit-installedOffset;
  return {installedHeld:holds.installedHeld-installedOffset,storedHeld:rest<holds.storedHeld?holds.storedHeld-rest:0n};
}

function calculate(totals:Fields,terms:Rates,acknowledgedPriorBalance:boolean,credit=0n):Held{
  const openingWork=amount(totals.previousInstalledCents),openingStock=amount(totals.previousStoredCents);
  const installed=amount(totals.installedCents),stored=amount(totals.storedCents);
  const current=amount(totals.currentCents),gross=amount(totals.toDateCents);
  if(installed+stored!==gross||openingWork+openingStock+current!==gross)return corrupt();
  const {installedHeld:openingWorkHold,storedHeld:openingStockHold}=outstanding(categoryHolds(openingWork,openingStock,terms),credit);
  if(acknowledgedPriorBalance&&(credit>0n||openingWorkHold+openingStockHold===0n))return corrupt();
  const previousInstalled=acknowledgedPriorBalance?0n:openingWorkHold;
  const previousStored=acknowledgedPriorBalance?0n:openingStockHold;
  const {installedHeld,storedHeld}=outstanding(categoryHolds(installed,stored,terms),credit);
  const total=installedHeld+storedHeld,change=total-previousInstalled-previousStored;
  return {installedBps:terms.installedBps,storedBps:terms.storedBps,acknowledgedPriorBalance,...(credit>0n?{releasedToDateCents:String(credit)}:{}),
    previousInstalledHeldCents:String(previousInstalled),previousStoredHeldCents:String(previousStored),
    installedHeldCents:String(installedHeld),storedHeldCents:String(storedHeld),totalHeldCents:String(total),
    changeHeldCents:String(change),currentNetCents:String(current-change),netToDateCents:String(gross-total)};
}

export function releaseLimit(held:bigint,inProgress:boolean){
  return held>0n&&inProgress?held-1n:held;
}

function releaseAmounts(totals:Fields,terms:Rates,previousReleased:bigint,released:bigint,legacy:boolean){
  const gross=amount(totals.toDateCents),work=amount(totals.installedCents),stock=amount(totals.storedCents);
  const remaining=amount(totals.remainingCents),inProgress=remaining>0n||stock>0n;
  if(['currentCents','newWorkCents','newStoredCents','storedInstalledCents'].some(k=>totals[k]!=='0')||
    gross!==amount(totals.previousCents)||gross+remaining!==amount(totals.scheduledCents)||gross!==work+stock||
    stock!==amount(totals.previousStoredCents)||work!==amount(totals.previousInstalledCents)||legacy&&inProgress)return corrupt();
  const formulaHolds=categoryHolds(work,stock,terms),formula=formulaHolds.installedHeld+formulaHolds.storedHeld;
  const opening=outstanding(formulaHolds,previousReleased);
  if(released<=0n||released>releaseLimit(opening.installedHeld+opening.storedHeld,inProgress))return corrupt();
  const cumulative=previousReleased+released,closing=outstanding(formulaHolds,cumulative),total=closing.installedHeld+closing.storedHeld;
  const retainage:Held={installedBps:terms.installedBps,storedBps:terms.storedBps,acknowledgedPriorBalance:false,
    ...(legacy?{}:{releasedToDateCents:String(cumulative)}),
    previousInstalledHeldCents:String(opening.installedHeld),previousStoredHeldCents:String(opening.storedHeld),
    installedHeldCents:String(closing.installedHeld),storedHeldCents:String(closing.storedHeld),
    totalHeldCents:String(total),changeHeldCents:String(-released),currentNetCents:String(released),netToDateCents:String(gross-total)};
  return {formulaHeldCents:String(formula),releasedToDateCents:String(cumulative),retainage};
}

export function prepareRetainageRelease(totals:Fields,prior:Held,previousReleasedCents:string,request:unknown){
  if(!object(request))return invalid('Enter the release amount, condition met and authority reference');
  exact(request,['amountCents','condition','authorityReference']);
  if(typeof request.amountCents!=='string'||!/^[1-9]\d{0,17}$/.test(request.amountCents))return invalid('Enter a positive retainage release in whole cents');
  const released=BigInt(request.amountCents);
  const inProgress=totals.remainingCents!=='0'||totals.storedCents!=='0';
  if(released>releaseLimit(amount(prior.totalHeldCents),inProgress))return invalid(inProgress?
    'A partial release must leave a positive hold while work or stored materials remain':
    'The requested release exceeds the accepted outstanding retainage');
  const condition=estimateText(request.condition,200,true),authorityReference=estimateText(request.authorityReference,200,true);
  const {formulaHeldCents,releasedToDateCents,retainage}=releaseAmounts(totals,prior,amount(previousReleasedCents),released,false);
  if(retainage.previousInstalledHeldCents!==prior.installedHeldCents||retainage.previousStoredHeldCents!==prior.storedHeldCents)return corrupt();
  return {retainage,retainageRelease:{amountCents:request.amountCents,condition,authorityReference,previousReleasedCents,releasedToDateCents,formulaHeldCents}};
}

export function validateRetainage(totals:Fields,value:unknown,release?:unknown){
  if(!object(value)||!rates(value)||typeof value.acknowledgedPriorBalance!=='boolean')return corrupt();
  let expected:Held;
  if(release!==undefined){
    if(!object(release)||Object.keys(release).length!==6||
      ![release.condition,release.authorityReference].every(s=>typeof s==='string'&&s.length<=200&&s.length>0&&s.trim()===s&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s)))return corrupt();
    const computed=releaseAmounts(totals,value,amount(release.previousReleasedCents),amount(release.amountCents),!Object.hasOwn(value,'releasedToDateCents'));
    if(computed.formulaHeldCents!==release.formulaHeldCents||computed.releasedToDateCents!==release.releasedToDateCents)return corrupt();
    expected=computed.retainage;
  }else expected=calculate(totals,value,value.acknowledgedPriorBalance,Object.hasOwn(value,'releasedToDateCents')?amount(value.releasedToDateCents):0n);
  if(Object.keys(value).length!==Object.keys(expected).length||
     Object.entries(expected).some(([key,v])=>value[key]!==v))return corrupt();
}

export function progressRetainage(totals:Fields,prior:Held|undefined,input:Fields,previousReleasedCents='0'):Held|undefined{
  const requested=input.retainageRates;
  if(Object.hasOwn(input,'retainageRates')&&(!rates(requested)||Object.keys(requested).length!==2))
    return invalid('Enter both retainage rates as whole basis points between 0 and 10000');
  const acknowledgment=input.acknowledgePriorRetainage;
  if(Object.hasOwn(input,'acknowledgePriorRetainage')&&typeof acknowledgment!=='boolean')
    return invalid('The opening retainage acknowledgement must be true or false');
  const terms=rates(requested)?requested:prior;
  if(!terms){
    if(acknowledgment)return invalid('Choose retainage rates before acknowledging an opening balance');
    return undefined;
  }
  if(prior&&(terms.installedBps!==prior.installedBps||terms.storedBps!==prior.storedBps))
    throw new ApiError('REVISION_CONFLICT',409,'Use the retainage rates from the accepted application');
  const opening=categoryHolds(amount(totals.previousInstalledCents),amount(totals.previousStoredCents),terms);
  const adoption=!prior&&opening.installedHeld+opening.storedHeld>0n;
  if(adoption!==Boolean(acknowledgment))return invalid(adoption?
    'Acknowledge the first retainage calculation on previously accepted work and materials':
    'Opening retainage acknowledgement only applies when introducing a hold on an accepted balance');
  const result=calculate(totals,terms,adoption,amount(previousReleasedCents));
  if(prior&&(result.previousInstalledHeldCents!==prior.installedHeldCents||result.previousStoredHeldCents!==prior.storedHeldCents))
    return corrupt();
  return result;
}
