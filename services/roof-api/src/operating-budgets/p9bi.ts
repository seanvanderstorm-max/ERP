import {cents,note,rule,type Rule} from './model.js';
import {monthsInRange,newLine,saveLine} from './plan-lines.js';
import {extendUnits,quantity} from './quantities.js';
export const actions:Rule[]=[rule('P9BI',(env,d)=>{
  const units=quantity(d.units),unitPriceCents=cents(d.unitPriceCents);
  const base=newLine(env,d,'sales_units',['income']);
  const monthlyUnits=monthsInRange(env,d,String(units));
  const monthlyCents=monthlyUnits.map(n=>extendUnits(n,unitPriceCents));
  return {data:{...d,units,unitPriceCents,reason:note(d.reason)},result:saveLine({...base,monthlyUnits,unitPriceCents},monthlyCents)};
})];
