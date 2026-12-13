import {scaled,stockEvents} from './balance.js';
import type {Env} from './journal.js';
export async function lotRemovals(env:Env,stockId:string,day='9999-12-31'){
  const byLot=new Map<string,bigint>();let total=0n;
  for(const e of await stockEvents(env,stockId,['scrap_surplus_stock','link_surplus_movement'],day)){
    const n=scaled(e.result.lotRemoved),id=e.result.lotSource.recordId;total+=n;byLot.set(id,(byLot.get(id)??0n)+n);
  }
  return {byLot,total};
}
