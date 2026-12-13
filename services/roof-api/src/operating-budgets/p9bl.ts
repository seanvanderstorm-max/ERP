import {integer,note,rule,type Rule} from './model.js';
import {lineByCode,newLine,saveLine} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BL',(env,d)=>{
  const source=lineByCode(env,d.lineRef,['headcount']),rateBps=integer(d.rateBps,0,10000);
  const line=newLine(env,d,'labor_burden',['cost_of_sales','expense'],source);
  const monthlyCents=source.monthlyCents.map((n:string)=>String((BigInt(n)*BigInt(rateBps)+5000n)/10000n));
  return {data:{...d,rateBps,reason:note(d.reason)},result:saveLine({...line,lineRef:source.code,rateBps},monthlyCents)};
})];
