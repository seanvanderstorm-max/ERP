import {cashImpact,classifications} from './cash-class.js';
import {verifiedChart} from './chart.js';
import {conflict,type Env,type V} from './model.js';
export function pairs(env:Env,extra?:V){
  const records=env.history.filter(e=>e.action==='record_noncash_pair').map(e=>e.data);
  if(extra)records.push(extra);
  const remaining=new Map(verifiedChart(env).rows.map(r=>[r.code,cashImpact(r)]));
  const classes=classifications(env);
  for(const p of records){
    const amount=BigInt(p.amountCents),a=remaining.get(p.fromCode),b=remaining.get(p.toCode);
    if(a===undefined||b===undefined||a<amount||-b<amount||p.fromCode===p.toCode||
      !classes.has(p.fromCode)||!classes.has(p.toCode)||classes.get(p.fromCode)==='cash'||classes.get(p.toCode)==='cash')
      return conflict('A noncash exchange needs available equal opposite movements in two classified noncash accounts.');
    remaining.set(p.fromCode,a-amount);remaining.set(p.toCode,b+amount);
  }
  return {records,remaining};
}
