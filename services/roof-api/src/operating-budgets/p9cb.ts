import {actualFor,approvedBudget,fiscalMonth} from './actual-source.js';
import {comparePeriod,plannedAccounts,varianceRows,varianceTotals} from './monthly-variance.js';
import {note,rule,type Rule,type V} from './model.js';
export const actions:Rule[]=[rule('P9CB',(env,d)=>{
  const throughMonth=fiscalMonth(env,d.throughMonth),{approval,report}=approvedBudget(env);
  const window:V[]=report.months.filter((m:V)=>m.month<=throughMonth);
  const covered=window.filter(m=>actualFor(env,m.month)),missingMonths=window.filter(m=>!actualFor(env,m.month)).map(m=>m.month);
  const months=covered.map(m=>comparePeriod(env,m.month));
  const plans=covered.flatMap(m=>m.rows),actuals=covered.flatMap(m=>actualFor(env,m.month)!.result.rows);
  const rows=varianceRows(plannedAccounts(env,plans),actuals);
  const comparison=covered.length?varianceTotals(rows):{budgetNetIncomeCents:null,actualNetIncomeCents:null,netIncomeVarianceCents:null};
  return {data:{throughMonth,reason:note(d.reason)},result:{throughMonth,approval,months,coveredMonths:covered.map(m=>m.month),missingMonths,
    complete:!missingMonths.length,rows,...comparison,fullPeriodBudgetNetIncomeCents:String(window.reduce((n,m)=>n+BigInt(m.netIncomeCents),0n))}};
})];
