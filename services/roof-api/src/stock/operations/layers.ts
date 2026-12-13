import type {V} from '../../claims/amendment-base.js';
import {decimal,scaled} from './balance.js';
import {history,table,type Env} from './journal.js';
export async function receiptLayer(env:Env,receipt:V,stockId:string,day:string){
  let balance=receipt.stockId===stockId&&receipt.result.effectiveDate<=day?scaled(receipt.result.baseQuantity):0n;
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+" WHERE branch_id=$1 AND event#>>'{result,effectiveDate}'<=$2 AND ("+
    "(operation='put_away_receipt' AND event#>>'{data,receipt,recordId}'=$3) OR event#>'{result,layerChanges}' @> $4::jsonb) ORDER BY entry_sequence",
    [env.branchId,day,receipt.recordId,JSON.stringify([{receiptId:receipt.recordId,stockId}])])).rows;
  for(const r of rows){
    const e=(await history(env.c,env.branchId,r.record_id,r.revision)).at(-1)!.event;
    if(e.operation==='put_away_receipt'&&e.result.sourceStockId!==e.result.destinationStockId){
      if(e.result.sourceStockId===stockId)balance-=scaled(e.result.baseQuantity);
      if(e.result.destinationStockId===stockId)balance+=scaled(e.result.baseQuantity);
    }
    for(const x of e.result.layerChanges??[])if(x.receiptId===receipt.recordId&&x.stockId===stockId)balance+=scaled(x.quantity);
  }
  return decimal(balance);
}
