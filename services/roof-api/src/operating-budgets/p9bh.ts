import {cents,note,rule,type Rule} from './model.js';
import {editable,inCalendar} from './dimensions.js';
import {lineByCode,saveLine} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BH',(env,d)=>{
  editable(env);const line=lineByCode(env,d.lineRef,['annual']),month=inCalendar(env,d.month),amountCents=cents(d.amountCents);
  const monthlyCents=[...line.monthlyCents];monthlyCents[env.book.months.indexOf(month)]=amountCents;
  return {data:{lineRef:line.code,month,amountCents,reason:note(d.reason)},result:saveLine(line,monthlyCents)};
})];
