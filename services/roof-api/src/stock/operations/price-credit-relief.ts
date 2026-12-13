import type {V} from '../../claims/amendment-base.js';
import {conflict} from '../count-journal.js';
import {proportionalSlice,roundedRatio,stockUnits} from './stock-value-math.js';

export function supplierPriceCreditRelief(credits:V[],original:bigint,returned:bigint,take:bigint,grossReceipt:bigint,priorRelief:bigint){
  if(!credits.length)return {amount:0n,relief:0n};
  const coverage=new Map<string,{amount:bigint;eligible:bigint;before:bigint}>();
  let amount=0n;
  for(const credit of credits){
    const applied=BigInt(credit.priceCreditCents),eligible=stockUnits(credit.eligibleQuantity),before=stockUnits(credit.priorSupplierReturnQuantity);
    if(applied<=0n||eligible>original||before>returned||original-before>eligible)
      return conflict('The price credit coverage does not support the selected supplier return.');
    amount+=applied;
    // Round partial credits with identical coverage together, regardless of how many credit notes the supplier sent.
    const key=before+'/'+eligible,part=coverage.get(key)??{amount:0n,eligible,before};
    part.amount+=applied;coverage.set(key,part);
  }
  let due=0n,totalApplicable=0n;
  for(const part of coverage.values()){
    due+=roundedRatio(part.amount*(returned+take-part.before),part.eligible);
    totalApplicable+=roundedRatio(part.amount*(original-part.before),part.eligible);
  }
  const gross=proportionalSlice(grossReceipt,original,returned,take);
  const futureGross=grossReceipt-roundedRatio(grossReceipt*(returned+take),original);
  const outstanding=totalApplicable-priorRelief;
  if(outstanding<0n||outstanding>gross+futureGross)return conflict('The retained credit exceeds the gross amount remaining for supplier returns.');
  // Bound a rounding cent to this claim and reserve enough gross value to settle every remaining credit cent.
  const floor=outstanding>futureGross?outstanding-futureGross:0n,ceiling=outstanding<gross?outstanding:gross;
  const needed=due-priorRelief,relief=needed<floor?floor:needed>ceiling?ceiling:needed;
  return {amount,relief};
}
