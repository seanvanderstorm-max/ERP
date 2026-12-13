import {cents,note,rule,type Rule} from './model.js';
import {monthsInRange,newLine,saveLine} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BM',(env,d)=>{
  const amountCents=cents(d.amountCents),line=newLine(env,d,'recurring_overhead',['expense']);
  return {data:{...d,amountCents,reason:note(d.reason)},result:saveLine({...line,fromMonth:d.fromMonth,throughMonth:d.throughMonth,amountCents},monthsInRange(env,d,amountCents))};
})];
