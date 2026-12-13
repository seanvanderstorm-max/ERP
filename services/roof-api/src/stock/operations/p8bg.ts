import {conflict} from '../count-journal.js';
import {operation,pin,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {financialRead,moneyReview,positionForEntry} from './stock-value-position.js';
import {proportionalSlice,roundedRatio,stockUnits} from './stock-value-math.js';
import {valuationTrail} from './stock-movement-value.js';
import {supplierPriceCreditRelief} from './price-credit-relief.js';
import type {V} from '../../claims/amendment-base.js';

export const actions:Definition[]=[{phase:'P8BG',action:'value_supplier_stock_return',title:'Value a supplier return at its source cost',review:true,access:financialRead,actionGrants:moneyReview,
  fields:[operation('returned','Supplier stock return','return_supplier_stock','returned'),operation('receipt','Valued source receipt','value_provisional_receipt','provisional')],
  async execute(env,d){
    const returned=await pinnedOperation(env,d.returned,'return_supplier_stock','returned'),receipt=await pinnedOperation(env,d.receipt,'value_provisional_receipt','provisional');
    if(returned.data.receipt.recordId!==receipt.data.receipt.recordId)return conflict('Select the provisional value for the original returned receipt.');
    await unused(env,'value_supplier_stock_return',returned.recordId);
    const sourceId=receipt.data.receipt.recordId,s=returned.result,take=stockUnits(s.baseQuantity),original=stockUnits(receipt.result.baseQuantity);
    const position=await positionForEntry(env,returned.stockId,s.effectiveDate);
    if(take<=0n||take>(position.layers.get(sourceId)??0n))return conflict('The return exceeds the remaining source receipt.');
    let historical=BigInt(receipt.result.provisionalCents),returnedUnits=0n;
    const priceCredits:V[]=[];let positivePriceDifference=0n,priorCreditRelief=0n;
    for(const e of await valuationTrail(env,sourceId,receipt.recordId)){
      if((e.result.effectiveDate??e.result.valueEffect?.day??Object.values(e.result.valueEffects??{}).map((v:any)=>v.day)[0])>s.effectiveDate)continue;
      if(['reconcile_stock_purchase_price','correct_closed_inventory_cost'].includes(e.action)&&e.data.provisional.recordId===receipt.recordId)historical+=BigInt(e.result.differenceCents);
      if(e.action==='reconcile_stock_purchase_price'&&e.data.provisional.recordId===receipt.recordId&&BigInt(e.result.differenceCents)>0n)
        positivePriceDifference+=BigInt(e.result.differenceCents);
      if(e.action==='allocate_inventory_supplier_credit'&&e.result.creditPurpose==='price_overcharge'&&e.data.provisional?.recordId===receipt.recordId)
        priceCredits.push(e.result);
      if(e.action==='value_supplier_stock_return'&&e.data.receipt.recordId===receipt.recordId)
        priorCreditRelief+=BigInt(e.result.priceCreditShareCents??'0');
      if(e.action==='allocate_stock_freight'){
        const share=e.result.allocations.find((line:{receipt:{recordId:string}})=>line.receipt.recordId===receipt.recordId);
        if(share)historical+=BigInt(share.allocatedCents);
      }
      if(e.action==='value_supplier_stock_return'&&e.data.receipt.recordId===receipt.recordId)returnedUnits+=stockUnits(e.result.baseQuantity);
    }
    const gross=proportionalSlice(historical,original,returnedUnits,take);
    const credit=supplierPriceCreditRelief(priceCredits,original,returnedUnits,take,historical,priorCreditRelief);
    const cost=gross-credit.relief;
    const premium=gross-proportionalSlice(historical-positivePriceDifference,original,returnedUnits,take)-credit.relief;
    if(cost<0n||position.value<0n||take>position.quantity)return conflict('Reconcile the supported supplier return to the remaining carrying value.');
    // A blended bin can hold a receipt at a different carrying cost. A final return clears the bin completely.
    const carrying=take===position.quantity?position.value:cost>position.value?roundedRatio(position.value*take,position.quantity):cost;
    return {stockId:returned.stockId,status:'valued',data:{receipt:pin(receipt),returned:pin(returned)},
      result:{identity:returned.recordId,baseQuantity:s.baseQuantity,baseUnit:s.baseUnit,returnCostCents:String(cost),historicalReceiptBasisCents:String(historical-credit.amount),
        grossReceiptBasisCents:String(historical),grossReturnCents:String(gross),priceCreditShareCents:String(credit.relief),
        embeddedPricePremiumCents:String(premium>0n?premium:0n),
        stockCarryingReliefCents:String(carrying),carryingVarianceCents:String(carrying-cost),remainingValueCents:String(position.value-carrying),
        sourceQuantities:{[sourceId]:String(-take)},valueEffect:{stockId:returned.stockId,day:s.effectiveDate,unit:s.baseUnit,
          quantityChange:'-'+s.baseQuantity,amountChangeCents:String(-carrying)},summary:'Compared the original source claim with the carrying value removed from the returning bin.'}};
  }}];
