import {fiscalMonth} from './actual-source.js';
import {requireCurrentOutlook} from './rolling-outlook.js';
import {code,conflict,edition,note,requireEvent,rule,wording,type Rule,type V} from './model.js';
export const actions:Rule[]=[rule('P9CE',(env,d)=>{
  const outlook=requireEvent(env,d.outlook,'build_rolling_outlook');
  requireCurrentOutlook(env,outlook);
  if(env.history.some(e=>e.action==='approve_outlook'&&e.data.outlook.sha256===outlook.sha256))
    return conflict('Prepare another outlook to revise an approved explanation.');
  const month=fiscalMonth(env,d.month),account=code(d.account);
  const period=outlook.result.months.find((m:V)=>m.month===month&&m.basis==='actual'),row=period?.rows.find((r:V)=>r.account===account);
  if(!row||row.varianceCents==='0')return conflict('Choose an actual month and account with a recorded variance.');
  const explanation=wording(d.explanation,2000,'the explanation of this difference'),basis=edition(outlook);
  const previous=env.history.findLast(e=>e.action==='explain_variance'&&e.data.outlook.sha256===outlook.sha256&&e.data.month===month&&e.data.account===account);
  return {data:{outlook:basis,month,account,explanation,reason:note(d.reason)},result:{outlook:basis,month,account,explanation,
    budgetCents:row.budgetCents,actualCents:row.actualCents,varianceCents:row.varianceCents,profitImpactCents:row.profitImpactCents,
    actuals:period.actuals,seal:period.seal,supersedes:previous?edition(previous):null}};
})];
