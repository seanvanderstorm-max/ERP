import {proposalHash} from '../proposals/presentation.js';
import {closeFor} from './source-close.js';
import {corrupt,type Env,type V} from './model.js';
export function totals(rows:V[]){
  const byClass=(key:string)=>rows.reduce((sum,row)=>row.classification===key?sum+BigInt(row.amountCents):sum,0n);
  const revenue=byClass('income'),direct=byClass('cost_of_sales'),expense=byClass('expense');
  return {revenueCents:String(revenue),costOfSalesCents:String(direct),grossProfitCents:String(revenue-direct),expenseCents:String(expense),netIncomeCents:String(revenue-direct-expense)};
}
export function sourceChart(env:Env){
  const source=closeFor(env),rows:V[]=source.rows,company=totals(rows);
  if(new Set(rows.map(r=>r.code)).size!==rows.length||rows.some(r=>!['income','cost_of_sales','expense'].includes(r.classification))||
    company.revenueCents!==source.incomeCents||company.costOfSalesCents!==source.costOfSalesCents||
    company.expenseCents!==source.expenseCents||company.netIncomeCents!==source.netIncomeCents)return corrupt();
  return {rows,company,seal:source.seal,actualsSha256:source.actualsSha256,chartSha256:proposalHash({rows,company,seal:source.seal})};
}
