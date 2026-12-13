import {cents,note,rule,type Rule} from './model.js';
import {lineByCode,newLine,saveLine} from './plan-lines.js';
import {extendUnits} from './quantities.js';
export const actions:Rule[]=[rule('P9BJ',(env,d)=>{
  const source=lineByCode(env,d.lineRef,['sales_units']),unitCostCents=cents(d.unitCostCents);
  const base=newLine(env,d,'direct_cost',['cost_of_sales'],source);
  const monthlyCents=source.monthlyUnits.map((units:string|number)=>extendUnits(units,unitCostCents));
  return {data:{...d,unitCostCents,reason:note(d.reason)},result:saveLine({...base,lineRef:source.code,unitCostCents,monthlyUnits:source.monthlyUnits},monthlyCents)};
})];
