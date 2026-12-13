import React,{useState} from 'react';
import {human,GroupValue} from './GroupReportingFields.jsx';
import VarianceComparison from './VarianceComparison.jsx';
import ComparisonDownload from './ComparisonDownload.jsx';
import StatementComparison from './StatementComparison.jsx';
import {comparativeViews} from './comparative-statement-views.mjs';

import {Facts,Figures} from './ReportEvidence.jsx';

export function ComparisonReview({values,detail}){
  const pins=Object.values(values).filter(v=>v?.sha256);
  const events=pins.length?detail.history.filter(e=>pins.some(p=>p.sha256===e.sha256)):[detail.latest];
  return <aside aria-label="Review basis">{events.map(e=><details key={e.sha256}><summary>Review edition {e.revision} · {human(e.action)}</summary>
    <p>{e.data.reason}</p><Figures name="Review figures" value={e.result}/></details>)}</aside>;
}
export default function ComparisonHistory({detail,api,forms,onFailure}){
  const [selected,select]=useState('');
  const event=detail.history.find(e=>e.sha256===selected)??detail.latest;
  const view=comparativeViews[event.action]??{},result=event.result;
  const main={...(result.set??{}),...result};delete main.set;
  if(event.action==='compare_chart_coverage')delete main.coverage;
  if(['compare_income','compare_balance_sheets'].includes(event.action))delete main.statement;
  if(event.action==='calculate_variances')delete main.rows;
  return <section aria-label="Comparison history"><h3>Comparison history</h3><label>Comparison edition<select value={event.sha256} onChange={e=>select(e.target.value)}>
    {detail.history.slice().reverse().map(e=><option key={e.sha256} value={e.sha256}>Edition {e.revision} · {comparativeViews[e.action]?.title??human(e.action)}</option>)}</select></label>
    <article key={event.sha256} aria-label="Comparison edition result"><h3>{view.title??human(event.action)}</h3><p>{event.data.reason}</p>
      <VarianceComparison event={event}/><StatementComparison event={event}/><Facts facts={main}/>{Object.entries(main).filter(([,v])=>v&&typeof v==='object').map(([key,value])=>
        <Figures key={key} name={key} value={value}/>)}
      <ComparisonDownload {...{api,event,forms,onFailure}}/>
      <details><summary>Source edition and inputs</summary><GroupValue name="inputs" value={event.data}/><p className="group-hash">{event.sha256}</p></details>
    </article></section>;
}
