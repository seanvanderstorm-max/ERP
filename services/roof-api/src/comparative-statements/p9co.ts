import {balanceClass,verifiedChart} from './chart.js';
import {corrupt,note,rule} from './model.js';
export const actions=[rule('P9CO',(env,d)=>{
  const chart=verifiedChart(env),rows=chart.rows.filter(r=>balanceClass(r.classification));
  const side=(key:'prior'|'current')=>{
    const close=env.book[key+'Close'];
    const sum=(classification:string)=>rows.filter(r=>r.classification===classification).reduce((n,r)=>n+BigInt(r[key+'Cents']),0n);
    const assets=sum('asset'),liabilities=sum('liability'),before=sum('equity'),total=before+BigInt(close.netIncomeCents);
    if(assets!==liabilities+total||String(total)!==close.equityCents||String(assets)!==close.assetsCents||String(liabilities)!==close.liabilitiesCents)return corrupt();
    return {assetsCents:String(assets),liabilitiesCents:String(liabilities),equityBeforeEarningsCents:String(before),netIncomeCents:close.netIncomeCents,equityCents:String(total)};
  };
  return {data:{reason:note(d.reason)},result:{statement:{rows,periods:env.book.periods,prior:side('prior'),current:side('current'),chartSha256:chart.chartSha256}}};
})];
