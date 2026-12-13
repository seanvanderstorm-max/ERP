import {bad,type V} from '../../claims/amendment-base.js';
import {ApiError} from '../../domain/errors.js';
import {conflict} from '../count-journal.js';
import {history,table,type Env} from './journal.js';
export const bucketKeys=['usable','damaged','quarantined','thirdParty'] as const;
export type StockAmounts=Record<typeof bucketKeys[number],string>;
export function scaled(text:string){
  if(typeof text!=='string'||! /^-?(0|[1-9]\d{0,16})(\.\d{1,3})?$/.test(text))return bad('Use an exact quantity with up to three decimal places.');
  const negative=text.startsWith('-'),[w,f='']=(negative?text.slice(1):text).split('.');
  const value=BigInt(w!)*1000n+BigInt(f.padEnd(3,'0'));
  return negative?-value:value;
}
export function decimal(value:bigint):string{
  if(value<0n)return '-'+decimal(-value);
  const fraction=String(value%1000n).padStart(3,'0').replace(/0+$/,'');
  return String(value/1000n)+(fraction?'.'+fraction:'');
}
export function quantities(buckets:StockAmounts){
  const owned=scaled(buckets.usable)+scaled(buckets.damaged)+scaled(buckets.quarantined);
  return {...buckets,companyOwned:decimal(owned),physical:decimal(owned+scaled(buckets.thirdParty))};
}
export function asAmounts(data:V):StockAmounts{
  return Object.fromEntries(bucketKeys.map(k=>[k,decimal(scaled(data[k]))])) as StockAmounts;
}
export async function position(env:Env,stockId:string,cutoff='9999-12-31'){
  const {rows}=await env.c.query('SELECT record_id,revision,extra,day,entry_sequence FROM ('+
    " SELECT record_id,revision,false AS extra,event#>>'{result,effect,date}' AS day,entry_sequence FROM "+table+
    " WHERE branch_id=$1 AND stock_id=$2::uuid AND event#>>'{result,effect,date}'<=$3 UNION ALL "+
    "SELECT record_id,revision,true AS extra,x.value->>'date' AS day,entry_sequence FROM "+table+
    " JOIN LATERAL jsonb_array_elements(coalesce(event#>'{result,extraEffects}','[]'::jsonb)) x ON true "+
    "WHERE branch_id=$1 AND x.value->>'stockId'=$2::text AND x.value->>'date'<=$3) affected ORDER BY day,entry_sequence",
    [env.branchId,stockId,cutoff]);
  let position:ReturnType<typeof quantities>|null=null,day:string|null=null,last:V|null=null;
  for(const r of rows){
    const e=(await history(env.c,env.branchId,r.record_id,r.revision)).at(-1)!.event,effect=r.extra?e.result.extraEffects.find((x:V)=>x.stockId===stockId):e.result.effect;
    const before:ReturnType<typeof quantities>|null=position;
    if(effect.kind==='set')position=quantities(asAmounts(effect.buckets));
    else if(effect.kind==='delta'&&before){
      const next={} as StockAmounts;
      for(const k of bucketKeys)next[k]=decimal(scaled(before[k])+scaled(effect.buckets[k]));
      position=quantities(next);
    }else throw new ApiError('INVENTORY_INTEGRITY',503,'Could not apply the recorded stock effect.');
    if(bucketKeys.some(k=>scaled(position![k])<0n))throw new ApiError('INVENTORY_INTEGRITY',503,'Stock effect produced a negative condition balance.');
    day=effect.date;last=e;
  }
  return {quantities:position,date:day,last};
}
export async function effect(env:Env,stockId:string,date:string,kind:'set'|'delta',buckets:StockAmounts){
  const before=await position(env,stockId);
  if(before.date&&date<before.date)return conflict('This change predates a recorded movement. Use the current stock date or later.');
  if(kind==='delta'&&!before.quantities)return conflict('Establish the stock baseline first.');
  const after={} as StockAmounts;
  for(const k of bucketKeys){
    const n=scaled(buckets[k])+(kind==='delta'?scaled(before.quantities![k]):0n);
    if(n<0n)return conflict('The movement exceeds available '+k+' stock.');
    after[k]=decimal(n);
  }
  return {effect:{date,kind,buckets},quantities:quantities(after)};
}
export function change(buckets:Partial<StockAmounts>):StockAmounts{
  return {usable:'0',damaged:'0',quarantined:'0',thirdParty:'0',...buckets};
}
export async function stockEvents(env:Env,stockId:string,actions:string[],cutoff='9999-12-31'){
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+
    " WHERE branch_id=$1 AND stock_id=$2 AND event->>'action'=ANY($3::text[]) AND coalesce(event#>>'{result,effectiveDate}',event#>>'{result,effect,date}','0001-01-01')<=$4 ORDER BY entry_sequence",
    [env.branchId,stockId,actions,cutoff])).rows;
  const events:V[]=[];
  for(const row of rows)events.push((await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event);
  return events;
}
export function positiveAmount(value:unknown){
  if(typeof value!=='string'||! /^(0|[1-9]\d{0,11})(\.\d{1,3})?$/.test(value)||scaled(value)<=0n)return bad('Enter a positive stock quantity with up to three decimal places.');
  return decimal(scaled(value));
}
