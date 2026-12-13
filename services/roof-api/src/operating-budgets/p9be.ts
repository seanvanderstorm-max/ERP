import {cents,note,rule,type Rule} from './model.js';
import {newLine,saveLine,spread} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BE',(env,d)=>{
  const annualCents=cents(d.annualCents),base=newLine(env,d,'annual',['income','cost_of_sales','expense']);
  return {data:{...d,reason:note(d.reason)},result:saveLine(base,spread(annualCents,Array(12).fill(1)))};
})];
