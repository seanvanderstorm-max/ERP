import {bad} from '../../claims/amendment-base.js';
import {decimal,position,scaled} from './balance.js';
import {history,pin,table,type Env} from './journal.js';
import {cents} from './stock-value-math.js';
import {values} from './stock-value-position.js';
import {dispatch,shipmentState,transferHistory} from './transfers.js';

export function signedCents(value:unknown){
  if(typeof value!=='string'||value==='-0')return bad('Enter a signed whole-cent amount.');
  return value.startsWith('-')?-cents(value.slice(1)):cents(value);
}
export async function branchStock(env:Env,day:string){
  const ids=await env.c.query('SELECT stock_id,record_id FROM '+table+
    " WHERE branch_id=$1 AND operation='establish_opening_stock' AND revision=1 AND event#>>'{result,effectiveDate}'<=$2 ORDER BY stock_id",[env.branchId,day]);
  const rows=[];
  for(const r of ids.rows){
    const opening=(await history(env.c,env.branchId,r.record_id,1))[0]!.event,stock=opening.result.stock;
    const valuation=await values(env,r.stock_id,day),quantity=await position(env,r.stock_id,day);
    const owned=quantity.quantities?.companyOwned??'0';
    rows.push({poolKind:'warehouse',stockId:r.stock_id,itemCode:stock.itemCode,location:stock.location,bin:stock.bin,unit:stock.unit,quantity:decimal(valuation.quantity),
      ownedQuantity:owned,quantityDifference:decimal(scaled(owned)-valuation.quantity),valueCents:String(valuation.value),lastSource:valuation.events.length?pin(valuation.events.at(-1)!):null});
  }
  const shipments=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{result,effectiveDate}'<=$3 ORDER BY record_id",[env.branchId,dispatch,day]);
  const movements=new Map<string,Awaited<ReturnType<typeof transferHistory>>>();
  for(const {record_id:id} of shipments.rows){
    const ship=(await history(env.c,env.branchId,id,1))[0]!.event,transferId=ship.result.transferId;
    let events=movements.get(transferId);
    if(!events){events=await transferHistory(env,transferId,day);movements.set(transferId,events);}
    const receipt=events.find(e=>e.recordId===transferId)!,pending=shipmentState(events,ship).pending,valuation=await values(env,id,day);
    if(!pending&&!valuation.events.length)continue;
    rows.push({poolKind:'in_transit',stockId:id,itemCode:receipt.result.source.itemCode,location:'In transit',bin:id,unit:ship.result.baseUnit,
      quantity:decimal(valuation.quantity),ownedQuantity:decimal(pending),quantityDifference:decimal(pending-valuation.quantity),
      valueCents:String(valuation.value),lastSource:valuation.events.length?pin(valuation.events.at(-1)!):null});
  }
  return rows;
}
