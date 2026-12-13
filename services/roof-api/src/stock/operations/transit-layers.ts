import type {V} from '../../claims/amendment-base.js';
import {stockTextKey} from '../count-journal.js';
import {decimal,scaled} from './balance.js';
import {history,table,type Env} from './journal.js';
import {receiptLayer} from './layers.js';
export async function dispatchLayers(env:Env,stockId:string,itemCode:string,unit:string,day:string,quantity:string){
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+" WHERE branch_id=$1 AND event->>'action'='receive_purchase_stock' "+
    "AND event#>>'{result,effectiveDate}'<=$2 ORDER BY entry_sequence",[env.branchId,day])).rows;
  const layers=[];let remaining=scaled(quantity);
  for(const row of rows){
    if(remaining===0n)break;
    const e=(await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event;
    if(stockTextKey(e.result.stock.itemCode)!==stockTextKey(itemCode)||stockTextKey(e.result.baseUnit)!==stockTextKey(unit))continue;
    const n=scaled(await receiptLayer(env,e,stockId,day)),take=n<remaining?n:remaining;
    if(take>0n){layers.push({receiptId:e.recordId,stockId,quantity:decimal(-take)});remaining-=take;}
  }
  return {layerChanges:layers,unlayeredQuantity:decimal(remaining)};
}
export function settleLayers(shipment:V,events:V[],quantity:string,destinationId:string|null,damaged='0'){
  // All earlier settlements draw from the same immutable consignment, including damaged units and confirmed loss.
  const settled=events.filter(e=>e.result.shipmentId===shipment.recordId).flatMap(e=>e.result.layerSettled??[]);
  const layerSettled=[],layerChanges=[];let remaining=scaled(quantity),available=remaining-scaled(damaged);
  for(const original of shipment.result.layerChanges??[]){
    const used=settled.filter(r=>r.receiptId===original.receiptId).reduce((n,r)=>n+scaled(r.quantity),0n);
    const free=-scaled(original.quantity)-used,take=free<remaining?free:remaining;
    if(take<=0n)continue;
    layerSettled.push({receiptId:original.receiptId,quantity:decimal(take)});
    const good=take<available?take:available;
    if(destinationId&&good>0n)layerChanges.push({receiptId:original.receiptId,stockId:destinationId,quantity:decimal(good)});
    available-=good;remaining-=take;
  }
  return {layerSettled,layerChanges};
}
