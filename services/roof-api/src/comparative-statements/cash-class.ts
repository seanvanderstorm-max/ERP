import {balanceClass,verifiedChart} from './chart.js';
import {code,conflict,type Env,type V} from './model.js';
export function movementRow(env:Env,key:unknown){
  const account=code(key),row=verifiedChart(env).rows.find(r=>r.code===account&&balanceClass(r.classification));
  if(!row)return conflict('Choose a balance sheet account on the validated comparison.');
  if(env.book.frozenBasis)return conflict('The comparison basis is frozen. Start a revised comparison for changes.');
  return row;
}
export function classifications(env:Env){
  const map=new Map<string,string>();
  for(const e of env.history){
    if(e.action==='designate_cash'){
      if(e.data.designation==='remove')map.delete(e.data.code);
      else map.set(e.data.code,'cash');
    }
    if(e.action==='classify_movement')map.set(e.data.code,e.data.bucket);
  }
  return map;
}
export const cashImpact=(row:V)=>BigInt(row.changeCents)*(row.classification==='asset'?-1n:1n);
