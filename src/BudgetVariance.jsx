import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';

export default function BudgetVariance({event}){
  if(!['compare_month','compare_year_to_date'].includes(event.action))return null;
  const r=event.result;
  const amount=v=>v==null?'Awaiting actuals':showCents(v);
  const impact=v=>BigInt(v)>0n?'Favorable':BigInt(v)<0n?'Unfavorable':'On budget';
  const rows=r.rows.map(row=>({...row,effect:impact(row.profitImpactCents)}));
  return <section aria-label="Budget and actual variance"><h4>Budget and actual variance · {r.month??r.throughMonth}</h4>
    {event.action==='compare_year_to_date'&&<p>{r.complete?'All elapsed months covered.':'Partial year-to-date comparison.'}
      {' Covered months: '+(r.coveredMonths.join(', ')||'None')+'.'} {r.missingMonths.length>0&&'Missing actuals: '+r.missingMonths.join(', ')+'.'}
      {' Full elapsed-period budget profit: '+showCents(r.fullPeriodBudgetNetIncomeCents)+'.'}</p>}
    <p>Budget profit <strong>{amount(r.budgetNetIncomeCents)}</strong> · Actual profit <strong>{amount(r.actualNetIncomeCents)}</strong> · Difference <strong>{amount(r.netIncomeVarianceCents)}</strong></p>
    <GroupTable title="Budget variance by account" rows={rows} columns={[['account','Account'],['label','Name'],['budgetCents','Budget'],['actualCents','Actual'],
      ['varianceCents','Actual less budget'],['profitImpactCents','Profit impact'],['effect','Outcome']]}/>
  </section>;
}
