import React from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {GroupTable} from './GroupTables.jsx';

export default function BudgetLineResult({event,months}){
  const line=event.result.line;
  if(!line||!Array.isArray(line.monthlyCents))return null;
  const rows=months.map((month,i)=>({month,plannedCents:line.monthlyCents[i]}));
  return <section aria-label="Monthly budget line"><h4>{line.label} · {line.code}</h4>
    <p>{line.account} · Annual target <strong>{showCents(line.annualCents)}</strong></p>
    <GroupTable title="Monthly budget line" rows={rows} columns={[['month','Fiscal month'],['plannedCents','Planned amount']]}/>
  </section>;
}
