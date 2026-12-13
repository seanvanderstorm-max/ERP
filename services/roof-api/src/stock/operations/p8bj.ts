import {conflict,countHistory} from '../count-journal.js';
import {date,field,history,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {decimal,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {approvedClass,financialRead,moneyReview,positionForEntry,releaseLayers} from './stock-value-position.js';
import {roundedRatio} from './stock-value-math.js';
import type {V} from '../../claims/amendment-base.js';

async function ownedBefore(env:Env,adjustment:V){
  const {rows}=await env.c.query('SELECT e.record_id,e.revision FROM '+table+' e WHERE e.branch_id=$1 AND e.entry_sequence<(SELECT entry_sequence FROM '+table+' WHERE id=$3) AND '+
    "((e.stock_id=$2::uuid AND e.event#>'{result,effect}' IS NOT NULL) OR EXISTS (SELECT FROM jsonb_array_elements(coalesce(e.event#>'{result,extraEffects}','[]')) x WHERE x->>'stockId'=$2::text)) ORDER BY e.entry_sequence",
    [env.branchId,adjustment.stockId,adjustment.id]);
  let balance:bigint|null=null;
  for(const r of rows){
    const e=(await history(env.c,env.branchId,r.record_id,r.revision)).at(-1)!.event;
    const effect=e.stockId===adjustment.stockId&&e.result.effect?e.result.effect:e.result.extraEffects.find((x:V)=>x.stockId===adjustment.stockId);
    const delta=scaled(effect.buckets.usable)+scaled(effect.buckets.damaged)+scaled(effect.buckets.quarantined);
    if(effect.kind==='set')balance=delta;else if(balance!==null)balance+=delta;
  }
  return balance;
}
export const actions:Definition[]=[{phase:'P8BJ',action:'value_stock_count_adjustment',title:'Value an authorized count adjustment',review:true,access:financialRead,actionGrants:moneyReview,
  fields:[operation('adjustment','Authorized count adjustment','propose_quantity_adjustment','authorized'),operation('classification','SKU cost class','classify_stock_sku','classified'),
    field('review','Valuation review evidence','textarea')],
  async execute(env,d){
    const adjustment=await pinnedOperation(env,d.adjustment,'propose_quantity_adjustment','authorized'),day=date(adjustment.result.effect.date);
    const stock=(await countHistory(env.c,env.branchId,adjustment.stockId,1))[0]!.event;
    const cls=await approvedClass(env,d.classification,stock.data.itemCode,day);
    await unused(env,'value_stock_count_adjustment',adjustment.id);
    const previous=await ownedBefore(env,adjustment),v=await positionForEntry(env,adjustment.stockId,day);
    if(previous===null||v.quantity!==previous)return conflict('Reconcile the valued opening and movements to the owned quantity before this count.');
    const delta=scaled(adjustment.result.quantities.companyOwned)-previous;
    if(delta>0n&&previous===0n)return conflict('The stock pool has no carrying rate for this gain. Obtain a supported opening value.');
    const value=previous>0n?roundedRatio(v.value*delta,previous):0n;
    const sourceQuantities=delta<0n?releaseLayers(v.layers,-delta):delta>0n?{[adjustment.id]:String(delta)}:{};
    return {stockId:adjustment.stockId,status:'valued',data:{adjustment:pin(adjustment),classification:pin(cls),review:reference(d.review)},
      result:{identity:adjustment.id,quantityChange:decimal(delta),ownedBefore:decimal(previous),ownedAfter:adjustment.result.quantities.companyOwned,
        adjustmentCents:String(value),remainingValueCents:String(v.value+value),sourceQuantities,valueEffect:{stockId:adjustment.stockId,day,unit:stock.data.unit,quantityChange:decimal(delta),amountChangeCents:String(value)},
        summary:'Valued the change in company-owned count at the approved inventory carrying rate.'}};
  }}];
