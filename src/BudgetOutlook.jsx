import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';

export default function BudgetOutlook({event}){
  if(event.action!=='build_rolling_outlook')return null;
  const r=event.result;
  return <section aria-label="Rolling outlook by fiscal month"><h4>Rolling outlook through {r.throughMonth}</h4>
    {r.scenarioComparison&&<p>Future months use {r.scenarioLabel} · Comparison edition {r.scenarioComparison.revision}</p>}
    <p>Full-year outlook profit <strong>{showCents(r.netIncomeCents)}</strong> · Approved baseline <strong>{showCents(r.baselineNetIncomeCents)}</strong>
      {' · Profit impact '+showCents(r.profitImpactCents)}</p>
    <GroupTable title="Rolling outlook by fiscal month" rows={r.months}
      columns={[['month','Fiscal month'],['basis','Basis'],['incomeCents','Revenue'],['costOfSalesCents','Direct cost'],
        ['expenseCents','Operating expense'],['netIncomeCents','Operating profit']]}/>
  </section>;
}
