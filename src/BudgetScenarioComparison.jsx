import React,{useState} from 'react';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';
export default function BudgetScenarioComparison({event}){
  const [selected,setSelected]=useState('');
  const comparison=event.result.comparison;
  if(!comparison)return null;
  const columns=[['month','Fiscal month'],['baselineNetIncomeCents','Baseline profit'],['scenarioNetIncomeCents','Scenario profit'],['differenceCents','Change in profit']];
  const month=comparison.months.find(m=>m.month===selected)??comparison.months[0];
  return <section aria-label="Scenario profit comparison"><h4>Scenario profit comparison</h4>
    <p>{comparison.label} · Annual change in profit <strong>{showCents(comparison.totals.differenceCents)}</strong></p>
    <GroupTable title="Scenario profit by month" rows={comparison.months} columns={columns}/>
    {month&&<details><summary>Inspect scenario accounts and assumptions</summary>
      <label>Scenario detail month<select value={month.month} onChange={e=>setSelected(e.target.value)}>
        {comparison.months.map(m=><option value={m.month} key={m.month}>{m.month}</option>)}</select></label>
      <GroupTable title="Scenario detail by account" rows={month.rows} columns={[['code','Account'],['label','Name'],
        ['department','Department'],['baselineCents','Baseline'],['amountCents','Scenario'],['differenceCents','Change']]}/>
      {comparison.assumptions.map(a=><p key={a.driver}>{a.driver.replaceAll('_',' ')} · {(a.changeBps/100).toFixed(2)}% · Edition {a.edition.revision}</p>)}
    </details>}
  </section>;
}
