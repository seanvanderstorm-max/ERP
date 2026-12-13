import React from 'react';
import {showCents} from './lib/inventory-money.mjs';

export function VarianceAccount({field,values,detail,change}){
  const outlook=detail.history.find(e=>e.sha256===values.outlook?.sha256);
  const selected=outlook?.result.months?.find(m=>m.month===values.month);
  const rows=(selected?.rows??[]).filter(r=>r.profitImpactCents!=null&&r.profitImpactCents!=='0');
  return <label>{field.label}<select aria-label={field.label} required value={values[field.key]??''} onChange={e=>change(field.key,e.target.value)}>
    <option value="">Choose an actual account with a variance</option>
    {rows.map(r=><option key={r.account} value={r.account}>{r.account} · {r.label} · {showCents(r.profitImpactCents)}</option>)}
  </select></label>;
}
export default function BudgetExplanations({event}){
  if(event.action!=='explain_variance')return null;
  const r=event.result;
  return <section aria-label="Explained budget variance"><h4>{r.month} · {r.account}</h4>
    <p>Actual less budget {showCents(r.varianceCents)} · Profit impact <strong>{showCents(r.profitImpactCents)}</strong></p>
    <p>{r.explanation}</p><small>Outlook edition {r.outlook.revision}</small></section>;
}
