import React from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function BudgetForecastBasis({field,values,change,detail}){
  const saved=detail.history.filter(e=>e.action==='compare_scenario').slice().reverse();
  const named=e=>detail.history.find(s=>s.sha256===e.result.comparison.scenario.sha256)?.data.label??'Planning scenario';
  const changed=e=>detail.history.slice(e.revision).some(later=>
    later.result.change?.scenario?.sha256===e.data.scenario.sha256||
    later.action==='compare_scenario'&&later.data.scenario.sha256===e.data.scenario.sha256);
  const selected=saved.find(e=>e.sha256===values[field.key]?.sha256);
  return <div><label>{field.label}<select aria-label={field.label} value={selected?.sha256??''} onChange={ev=>{
    const e=saved.find(s=>s.sha256===ev.target.value);
    change(field.key,e?{id:e.workbookId,revision:e.revision,sha256:e.sha256}:null);
  }}><option value="">Use approved budget for future months</option>{saved.map(e=>
    <option key={e.sha256} value={e.sha256}>{named(e)} · Edition {e.revision}{changed(e)?' · Previous comparison':''}</option>)}</select></label>
    {selected&&<p>Selected scenario annual profit · {showCents(selected.result.comparison.totals.scenarioNetIncomeCents)}</p>}
    {selected&&changed(selected)&&<p>Choose the latest comparison or compare this scenario again after its assumption change.</p>}
  </div>;
}
