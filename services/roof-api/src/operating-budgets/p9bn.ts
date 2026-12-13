import {cents,note,rule,type Rule} from './model.js';
import {inCalendar} from './dimensions.js';
import {newLine,saveLine} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BN',(env,d)=>{
  const month=inCalendar(env,d.month),amountCents=cents(d.amountCents),line=newLine(env,d,'capital_purchase',['asset']);
  const monthlyCents=env.book.months.map((m:string)=>m===month?amountCents:'0');
  return {data:{...d,month,amountCents,reason:note(d.reason)},result:saveLine({...line,month,amountCents},monthlyCents)};
})];
