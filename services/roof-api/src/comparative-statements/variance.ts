import {verifiedChart} from './chart.js';
import type {Env,V} from './model.js';
export const abs=(v:bigint)=>v<0n?-v:v;
export function variances(env:Env):V[]{
  return verifiedChart(env).rows.map(row=>{
    const prior=BigInt(row.priorCents),delta=BigInt(row.changeCents),base=abs(prior);
    const basisPoints=base===0n?null:String((delta<0n?-1n:1n)*((abs(delta)*10000n+base/2n)/base));
    return {...row,changeBasisPoints:basisPoints,percentStatus:base===0n?'no_prior_base':'comparable'};
  });
}
