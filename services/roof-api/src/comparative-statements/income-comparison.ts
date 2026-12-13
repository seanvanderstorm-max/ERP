import {corrupt,type Env,type V} from './model.js';
import {balanceClass,verifiedChart} from './chart.js';
export function comparativeIncome(env:Env){
  const chart=verifiedChart(env),rows=chart.rows.filter(r=>!balanceClass(r.classification));
  const amounts=(side:'prior'|'current')=>{
    const total=(classification:string)=>rows.filter(r=>r.classification===classification).reduce((sum,r)=>sum+BigInt(r[side+'Cents']),0n);
    const revenue=total('income'),direct=total('cost_of_sales'),expense=total('expense'),profit=revenue-direct-expense;
    if(String(profit)!==env.book[side+'Close'].netIncomeCents)return corrupt();
    return {revenueCents:String(revenue),costOfSalesCents:String(direct),grossProfitCents:String(revenue-direct),expenseCents:String(expense),netIncomeCents:String(profit)};
  };
  return {periods:env.book.periods,rows,prior:amounts('prior'),current:amounts('current'),chartSha256:chart.chartSha256};
}
