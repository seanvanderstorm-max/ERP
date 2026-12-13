import {cents,integer,note,rule,type Rule} from './model.js';
import {monthsInRange,newLine,saveLine} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BK',(env,d)=>{
  const headcount=integer(d.headcount,0,100000),monthlyPayCents=cents(d.monthlyPayCents);
  const line=newLine(env,d,'headcount',['cost_of_sales','expense']);
  const monthlyHeadcount=monthsInRange(env,d,String(headcount));
  const monthlyCents=monthlyHeadcount.map(n=>String(BigInt(n)*BigInt(monthlyPayCents)));
  return {data:{...d,headcount,monthlyPayCents,reason:note(d.reason)},result:saveLine({...line,monthlyHeadcount,monthlyPayCents},monthlyCents)};
})];
