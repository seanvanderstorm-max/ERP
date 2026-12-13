import {conflict,countHistory} from '../count-journal.js';
import {field,operation,pin,reference,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {approvedClass,financialRead,moneyWrite,positionForEntry,receivedSource} from './stock-value-position.js';
import {cents,roundedRatio,stockUnits} from './stock-value-math.js';
import {movementDefinition} from './stock-movement-value.js';

export const actions:Definition[]=[{phase:'P8BB',action:'value_provisional_receipt',title:'Value a stock receipt provisionally',access:financialRead,actionGrants:moneyWrite,
  fields:[{...operation('receipt','Warehouse receipt','receive_purchase_stock','received'),referenceActions:['receive_purchase_stock','receive_damaged_stock']},operation('classification','SKU cost class','classify_stock_sku','classified'),
    field('unitCostCents','Provisional price per base unit (USD)','money'),field('evidence','Supplier price reference','text')],
  async execute(env,d){
    const receipt=await receivedSource(env,d.receipt),s=receipt.result;
    const buckets=s.effect?.buckets;
    if(!receipt.stockId||!s.baseUnit||s.effect?.kind!=='delta'||!buckets||stockUnits(s.baseQuantity)<=0n||
      stockUnits(buckets.usable)+stockUnits(buckets.damaged)+stockUnits(buckets.quarantined)!==stockUnits(s.baseQuantity))
      return conflict('The receipt must add a positive company-owned warehouse quantity.');
    const stock=(await countHistory(env.c,env.branchId,receipt.stockId,1))[0]!.event;
    const classification=await approvedClass(env,d.classification,stock.data.itemCode,s.effectiveDate);
    await unused(env,'value_provisional_receipt',receipt.recordId);
    await positionForEntry(env,receipt.stockId,s.effectiveDate);
    const price=cents(d.unitCostCents),value=roundedRatio(price*stockUnits(s.baseQuantity),1000n);
    return {stockId:receipt.stockId,status:'provisional',data:{receipt:pin(receipt),classification:pin(classification),unitCostCents:String(price),evidence:reference(d.evidence)},
      result:{identity:receipt.recordId,sourceQuantities:{[receipt.recordId]:String(stockUnits(s.baseQuantity))},baseUnit:s.baseUnit,baseQuantity:s.baseQuantity,provisionalCents:String(value),valueEffect:{
        stockId:receipt.stockId,day:s.effectiveDate,unit:s.baseUnit,quantityChange:s.baseQuantity,amountChangeCents:String(value)},
        summary:'Provisional receipt value for '+s.baseQuantity+' '+s.baseUnit+' of '+stock.data.itemCode+'.'}};
  }},movementDefinition];
