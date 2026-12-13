import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';

export default function BudgetApproval({event}){
  if(event.action!=='approve_outlook')return null;
  const r=event.result;
  return <section aria-label="Approved outlook review"><h4>Approved outlook review</h4>
    <p>Outlook edition {r.outlook.revision} · Full-year profit <strong>{showCents(r.netIncomeCents)}</strong> · Baseline <strong>{showCents(r.baselineNetIncomeCents)}</strong></p>
    <p>{r.explanations.length} explained account differences · {r.unexplained.length} without an explanation</p>
    {r.explanations.length>0&&<GroupTable title="Reviewed explanations" rows={r.explanations}
      columns={[['month','Month'],['account','Account'],['profitImpactCents','Profit impact'],['explanation','Explanation']]}/>}
    {r.unexplained.length>0&&<GroupTable title="Open differences at approval" rows={r.unexplained}
      columns={[['month','Month'],['account','Account'],['profitImpactCents','Profit impact']]}/>}
  </section>;
}
