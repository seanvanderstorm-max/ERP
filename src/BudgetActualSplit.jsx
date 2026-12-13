import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';

export function ActualAccount({field,values,change,detail}){
  const actual=detail.history.findLast(e=>e.action==='attach_sealed_actuals'&&e.data.month===values.month);
  const rows=actual?.result.rows??[];
  return <label>{field.label}<select aria-label={field.label} required value={values[field.key]??''} onChange={e=>change(field.key,e.target.value)}>
    <option value="">Choose an account from the selected actual month</option>
    {rows.map(r=><option key={r.code} value={r.code}>{r.code} · {r.label} · {showCents(r.amountCents)}</option>)}</select></label>;
}
export default function BudgetActualSplit({event,book}){
  if(event.action!=='attribute_actuals')return null;
  const r=event.result;
  return <section aria-label="Actual allocation reconciliation"><h4>{r.month} · {r.account}</h4>
    <p>Company actual <strong>{showCents(r.companyActualCents)}</strong> · Assigned <strong>{showCents(r.allocatedCents)}</strong> · Unassigned <strong>{showCents(r.unallocatedCents)}</strong></p>
    <GroupTable title="Actual allocation reconciliation" rows={r.allocations.map(row=>({...row,branch:book.branches.find(b=>b.id===row.branch)?.label??'Company-wide'}))}
      columns={[['branch','Branch'],['department','Department'],['budgetCents','Budget'],['actualCents','Actual']]}/>
  </section>;
}
