import BudgetDimensions from './BudgetDimensions.jsx';
import BudgetLineResult from './BudgetLineResult.jsx';
import BudgetProfile from './BudgetProfile.jsx';
import BudgetDistribution from './BudgetDistribution.jsx';
import BudgetProjection from './BudgetProjection.jsx';
import BudgetScenarioChange from './BudgetScenarioChange.jsx';
import BudgetScenarioComparison from './BudgetScenarioComparison.jsx';
import {AttachedBudgetActuals} from './BudgetSealedMonth.jsx';
import BudgetVariance from './BudgetVariance.jsx';
import BudgetActualSplit from './BudgetActualSplit.jsx';
import BudgetOutlook from './BudgetOutlook.jsx';
import BudgetExplanations from './BudgetExplanations.jsx';
import BudgetApproval from './BudgetApproval.jsx';
import BudgetExport from './BudgetExport.jsx';
import React,{useState} from 'react';
import {GroupValue,human} from './GroupReportingFields.jsx';
import {budgetViews} from './operating-budget-views.mjs';

export function BudgetEvidence({event}){
  const result=Object.fromEntries(Object.entries(event.result).filter(([k])=>k!=='set'));
  return <details><summary>Supporting figures and assumptions</summary>
    <GroupValue name="inputs" value={event.data}/>
    <GroupValue name="result" value={result}/>
    <p>Edition fingerprint · <code>{event.sha256}</code></p></details>;
}

export default function BudgetHistory({detail,api,forms,onFailure}){
  const [selected,setSelected]=useState('');
  const event=detail.history.find(e=>e.sha256===selected)??detail.latest;
  const view=budgetViews[event.action];
  return <section aria-label="Budget history"><BudgetDimensions book={detail.workbook}/><h3>Budget history</h3>
    <label>Budget edition<select value={event.sha256} onChange={e=>setSelected(e.target.value)}>
      {[...detail.history].reverse().map(e=><option value={e.sha256} key={e.sha256}>Edition {e.revision} · {budgetViews[e.action]?.title??human(e.action)}</option>)}
    </select></label>
    <article key={event.sha256} aria-label="Budget edition result">
      <h4>{view?.title??human(event.action)}</h4>
      <p>{event.data.reason}</p>
      <BudgetLineResult event={event} months={detail.workbook.months}/>
      <BudgetProfile event={event} months={detail.workbook.months}/>
      <BudgetDistribution event={event} book={detail.workbook}/>
      <BudgetProjection event={event}/>
      <BudgetScenarioChange event={event}/>
      <BudgetScenarioComparison event={event}/>
      <AttachedBudgetActuals event={event}/>
      <BudgetVariance event={event}/>
      <BudgetActualSplit event={event} book={detail.workbook}/>
      <BudgetOutlook event={event}/>
      <BudgetExplanations event={event}/>
      <BudgetApproval event={event}/>
      <BudgetExport {...{event,api,forms,onFailure}}/>
      <BudgetEvidence event={event}/>
    </article></section>;
}
