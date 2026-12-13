import {bad,cents,conflict,integer,note,rule,type Rule,type V} from './model.js';
import {inCalendar} from './dimensions.js';
import {lineByCode,newLine,saveLine,spread} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BO',(env,d)=>{
  const asset=lineByCode(env,d.lineRef,['capital_purchase']),fromMonth=inCalendar(env,d.fromMonth);
  const lifeMonths=integer(d.lifeMonths,1,600),salvageCents=cents(d.salvageCents);
  if(fromMonth<asset.month||BigInt(salvageCents)>BigInt(asset.amountCents))return bad('Start on or after purchase and keep residual value within cost.');
  if(env.book.lines.some((line:V)=>line.kind==='depreciation'&&line.lineRef===asset.code))return conflict('This purchase already has a depreciation schedule.');
  const line=newLine(env,d,'depreciation',['expense','cost_of_sales'],asset);
  const schedule=spread(String(BigInt(asset.amountCents)-BigInt(salvageCents)),Array(lifeMonths).fill(1));
  const index=env.book.months.indexOf(fromMonth),monthlyCents=env.book.months.map((_:string,i:number)=>schedule[i-index]??'0');
  return {data:{...d,fromMonth,lifeMonths,salvageCents,reason:note(d.reason)},result:saveLine({...line,lineRef:asset.code,fromMonth,lifeMonths,salvageCents},monthlyCents)};
})];
