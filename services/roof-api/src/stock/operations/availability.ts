import type {V} from '../../claims/amendment-base.js';
import {conflict} from '../count-journal.js';
import {decimal,position,scaled} from './balance.js';
import {history,table,type Env} from './journal.js';
export async function commitments(env:Env,stockId:string,day:string){
  const result:V[]=[];
  const rows=(await env.c.query('SELECT record_id,revision,other FROM ('+
    "SELECT record_id,revision,false AS other,entry_sequence FROM "+table+" WHERE branch_id=$1 AND stock_id=$2::uuid AND event#>'{result,commitmentChange}' IS NOT NULL AND event#>>'{result,effectiveDate}'<=$3 UNION ALL "+
    "SELECT record_id,revision,true AS other,entry_sequence FROM "+table+" JOIN LATERAL jsonb_array_elements(coalesce(event#>'{result,extraCommitments}','[]'::jsonb)) x ON true "+
    "WHERE branch_id=$1 AND x.value->>'stockId'=$2::text AND event#>>'{result,effectiveDate}'<=$3) affected ORDER BY entry_sequence",[env.branchId,stockId,day])).rows;
  for(const row of rows){
    const e=(await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event;
    if(row.other){const x=e.result.extraCommitments.find((x:V)=>x.stockId===stockId);result.push({...e,result:{...e.result,commitmentChange:x.quantity}});}
    else result.push(e);
  }
  return result.filter(e=>!e.result.expiresOn||e.result.expiresOn>=day);
}
export async function availability(env:Env,stockId:string,day:string){
  const stock=await position(env,stockId,day);if(!stock.quantities)return conflict('Establish an opening quantity through the selected date.');
  const events=await commitments(env,stockId,day),committed=events.reduce((n,r)=>n+scaled(r.result.commitmentChange),0n);
  return {...stock.quantities,committed:decimal(committed),available:decimal(scaled(stock.quantities.usable)-committed)};
}
