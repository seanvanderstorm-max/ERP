import {centerFor,reference} from './allocation.js';
import {editable} from './source-close.js';
import {bad,code,exact,integer,note,rule,wording,type V} from './model.js';
export const actions=[rule('P9DY',(env,d)=>{
  editable(env);const key=code(d.code),label=wording(d.label,120,'the shared cost driver name'),source=reference(d.reference);
  if(!Array.isArray(d.weights)||d.weights.length<2)return bad('Choose at least two cost centers and their evidenced weights.');
  const seen=new Set<string>(),weights=d.weights.map((raw:V)=>{
    exact(raw,['center','weight']);const center=centerFor(env,raw.center).code;
    if(seen.has(center))return bad('Use each cost center once.');seen.add(center);
    return {center,weight:String(integer(raw.weight,1,1000000))};
  }).sort((a:V,b:V)=>a.center.localeCompare(b.center));
  return {data:{code:key,label,weights,reference:source,reason:note(d.reason)},result:{driver:{code:key,label,weights,reference:source},
    totalWeight:String(weights.reduce((n:bigint,r:V)=>n+BigInt(r.weight),0n))}};
})];
