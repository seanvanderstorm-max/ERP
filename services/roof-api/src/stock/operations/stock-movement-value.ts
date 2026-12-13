import {id,type V} from '../../claims/amendment-base.js';
import {conflict} from '../count-journal.js';
import {decimal} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {field,history,notFound,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {roundedRatio,stockUnits,weightedSplit} from './stock-value-math.js';
import {financialRead,moneyReview,positionForEntry,releaseLayers,values,type ValueEffect} from './stock-value-position.js';

const statuses:Record<string,string>={put_away_receipt:'placed',dispatch_stock_transfer:'dispatched',receive_stock_transfer:'received',
  resolve_transfer_shortage:'resolved',match_transfer_overdelivery:'matched',receive_transfer_damage:'received',receive_refused_transfer:'returned'};
export const carry='carry_stock_movement_cost';
export const movementDefinition:Definition={
  phase:'P8BB',action:carry,title:'Carry cost with a verified stock movement',review:true,access:financialRead,actionGrants:moneyReview,
  fields:[{...operation('movement','Verified physical movement','put_away_receipt','placed'),referenceActions:Object.keys(statuses),referenceStatuses:[...new Set(Object.values(statuses))]},
    field('evidence','Cost movement reconciliation','text')],
  async execute(env,d){
    const current=(await history(env.c,env.branchId,id(d.movement?.recordId))).at(-1)?.event;
    if(!current)return notFound();
    const status=statuses[current.operation];if(!status)return conflict('Select an accepted physical stock movement.');
    const m=await pinnedOperation(env,d.movement,current.operation,status),s=m.result,put=m.operation==='put_away_receipt',sent=m.operation==='dispatch_stock_transfer';
    const day=s.effectiveDate,q=stockUnits(s.baseQuantity),from=put||sent?s.sourceStockId:s.shipmentId;
    const to=put?s.destinationStockId:sent?m.recordId:stockUnits(s.lostQuantity??'0')>0n?null:stockUnits(s.originReturned??'0')>0n?s.sourceStockId:s.destinationStockId;
    await unused(env,carry,m.recordId);
    if(put&&from===to)return conflict('Same-bin placement keeps its existing carrying value.');
    if(q<=0n||!from)return conflict('This movement must have a positive verified quantity and source.');
    const source=await positionForEntry(env,from,day);
    if(q>source.quantity||source.value<0n)return conflict('Value the source stock or its dispatch before carrying this movement.');
    if(to)await positionForEntry(env,to,day);
    const byReceipt=new Map<string,bigint>();
    const trace=put?[{receiptId:m.data.receipt.recordId,quantity:s.baseQuantity}]:sent?s.layerChanges??[]:s.layerSettled??[];
    for(const l of trace){
      const amount=stockUnits(String(l.quantity).replace(/^-/,''));
      byReceipt.set(l.receiptId,(byReceipt.get(l.receiptId)??0n)+amount);
    }
    let unassigned=q;const available=new Map(source.layers),decrease:Record<string,string>={};
    for(const [receipt,amount] of byReceipt){
      const qty=available.get(receipt)??0n;
      if(amount>qty||amount>unassigned)return conflict('Carry the original receipt layer through every preceding bin and shipment.');
      decrease[receipt]=String(-amount);available.set(receipt,qty-amount);unassigned-=amount;
    }
    if(unassigned>0n)for(const [receipt,negative] of Object.entries(releaseLayers(available,unassigned)))
      decrease[receipt]=String(BigInt(decrease[receipt]??'0')+BigInt(negative));
    const amount=roundedRatio(source.value*q,source.quantity),effects:Record<string,ValueEffect>={},layers:Record<string,Record<string,string>>={};
    effects[from]={stockId:from,day,unit:s.baseUnit,quantityChange:decimal(-q),amountChangeCents:String(-amount)};layers[from]=decrease;
    if(to){
      effects[to]={stockId:to,day,unit:s.baseUnit,quantityChange:decimal(q),amountChangeCents:String(amount)};
      layers[to]=Object.fromEntries(Object.entries(decrease).map(([k,v])=>[k,String(-BigInt(v))]));
    }
    return {stockId:m.stockId,status:'carried',data:{movement:pin(m),evidence:reference(d.evidence)},
      result:{identity:m.recordId,fromPoolId:from,toPoolId:to,shipmentId:sent?m.recordId:s.shipmentId??null,baseUnit:s.baseUnit,baseQuantity:s.baseQuantity,
        effectiveDate:day,carriedCents:String(amount),lossCents:to?'0':String(amount),valueEffects:effects,sourceQuantitiesByStock:layers,
        summary:to?'Carried the source pool cost with the physical movement.':'Recognized the carrying cost of the confirmed physical loss.'}};
  }
};
export async function valuationTrail(env:Env,sourceId:string,provisionalId:string){
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+
    " WHERE branch_id=$1 AND (event#>'{result,valueEffects}' IS NOT NULL OR event#>'{result,valueEffect}' IS NOT NULL) AND ("+
    " (event#>'{result,sourceQuantities}') ? $2 OR EXISTS (SELECT 1 FROM jsonb_each(COALESCE(event#>'{result,sourceQuantitiesByStock}','{}')) v WHERE v.value ? $2)"+
    " OR event#>>'{data,provisional,recordId}'=$3 OR event#>>'{data,receipt,recordId}'=$3 OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(event#>'{result,allocations}','[]')) a WHERE a#>>'{receipt,recordId}'=$3)) ORDER BY entry_sequence",
    [env.branchId,sourceId,provisionalId])).rows;
  const events:V[]=[];
  for(const row of rows)events.push((await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event);
  return events;
}
export function netLayer(event:V,receiptId:string){
  const maps=event.result.sourceQuantitiesByStock;
  return maps?Object.values(maps as Record<string,Record<string,string>>).reduce((sum,m)=>sum+BigInt(m[receiptId]??'0'),0n):BigInt(event.result.sourceQuantities?.[receiptId]??'0');
}
export async function apportioned(env:Env,receiptId:string,origin:string,unit:string,day:string,amount:bigint,original:bigint){
  const {rows}=await env.c.query('SELECT DISTINCT m.key AS pool FROM '+table+
    " CROSS JOIN LATERAL jsonb_each(COALESCE(event#>'{result,sourceQuantitiesByStock}','{}'::jsonb)) m WHERE branch_id=$1 AND m.value ? $2 ORDER BY m.key",[env.branchId,receiptId]);
  const weights=[],positions=new Map<string,bigint>();
  for(const poolId of new Set([origin,...rows.map(r=>String(r.pool))])){
    const p=await values(env,poolId),qty=p.layers.get(receiptId)??0n;
    if(qty>0n){await positionForEntry(env,poolId,day);weights.push({key:poolId,weight:qty});positions.set(poolId,p.value);}
  }
  await positionForEntry(env,origin,day);
  const remaining=weights.reduce((n,w)=>n+w.weight,0n);
  if(original<=0n||remaining>original)return conflict('The remaining receipt layers exceed their original quantity.');
  const held=roundedRatio(amount*remaining,original),parts=weights.length?weightedSplit(held,weights):{};
  const effects:Record<string,ValueEffect>={[origin]:{stockId:origin,day,unit,quantityChange:'0',amountChangeCents:'0'}};
  for(const [stockId,cents] of Object.entries(parts)){
    if(positions.get(stockId)!+BigInt(cents)<0n)return conflict('The source reduction would exceed a pool carrying balance.');
    effects[stockId]={stockId,day,unit,quantityChange:'0',amountChangeCents:cents};
  }
  return {held,remaining,parts,effects};
}
