import React,{lazy,Suspense,useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';
import {localCalendarDay} from './lib/workspace-overview.mjs';
import {summarySource,validateCostPage} from './lib/comparative-job-costs.mjs';

import JobCostTrace from './JobCostTrace.jsx';
function CostDetail({api,cutoff,jobId,onFailure}){
 const result=useInventoryPage(api,'/v1/job-costs/budget-actuals?'+new URLSearchParams({cutoff,jobId}),r=>validateCostPage(r,cutoff),onFailure);
 if(result.items[0])return <JobCostTrace entry={result.items[0]}/>;
 return <p role="status">{result.busy?'Loading supporting records…':'Job cost detail is unavailable.'}</p>;
}
const Entry=lazy(()=>import('./JobCostsWorkspace.jsx').then(m=>({default:m.JobCostEntryForm})));

function Money({value}){return value==null?'—':showCents(value);}
function Amount({value,source,status}){
  return <><Money value={value}/><small>{summarySource(status,source)}</small></>;
}
function ComparisonRows({api,cutoff,onFailure,onAdd}){
  const [selected,select]=useState(null);
  const page=useInventoryPage(api,'/v1/job-costs/budget-actuals?'+new URLSearchParams({cutoff}),
    response=>validateCostPage(response,cutoff),onFailure);
  return <><div className="group-table" tabIndex={0} role="region" aria-label="Job cost comparison">
    <table aria-label="Job costs at the selected cutoff"><thead><tr>
      {['Job','Reviewed budget','Actual job cost','Over / (under) budget','Source records'].map(label=><th scope="col" key={label}>{label}</th>)}{onAdd&&<th scope="col">Cost entry</th>}
    </tr></thead><tbody>{page.items.map(row=><tr key={row.jobId}><th scope="row">{row.number?row.number+' · ':''}{row.title}</th>
      <td><Amount value={row.budgetCents} status={row.budgetStatus} source={row.budgetSource}/></td>
      <td><Amount value={row.actualCents} status={row.actualStatus} source={row.actualSource}/></td>
      <td>{row.varianceCents==null?'Awaiting comparable figures':<Money value={row.varianceCents}/>}</td><td><button type="button" className="text-button" onClick={()=>select(row.jobId)}>Trace job costs</button></td>{onAdd&&<td><button type="button" className="text-button" aria-label={'Add job cost for '+row.title} onClick={()=>onAdd(row)}>Add job cost</button></td>}</tr>)}</tbody></table></div>
    {page.busy&&<p role="status">Loading job costs…</p>}
    {!page.busy&&!page.error&&!page.items.length&&<p>No jobs are available for this cutoff.</p>}
    <PageControls page={page} label="Load more job costs"/>{selected&&<CostDetail key={selected} {...{api,cutoff,onFailure}} jobId={selected}/>}</>;
}
export default function CashJobCostComparison({api,ctx,onFailure}){
  const [entry,choose]=useState(null),[saved,notify]=useState(false);
  const [day,setDay]=useState(()=>localCalendarDay()),[cutoff,apply]=useState(day),[rev,refresh]=useState(0);
  if(entry)return <Suspense fallback={<p role="status">Opening job cost…</p>}><Entry {...{api,ctx,onFailure}} kind="source" initialJobId={entry.jobId} jobs={[{id:entry.jobId,title:entry.title,number:entry.number}]} onCancel={()=>choose(null)} onSaved={()=>{choose(null);notify(true);refresh(n=>n+1);}}/></Suspense>;
  return <section className="card padded group-reporting"><h2>Job budget vs. actuals</h2>{saved&&<p role="status">Job cost draft saved. It is available for review in Job costs.</p>}
    <p>Select the reporting cutoff used by the reviewed job budget and cost records. A positive variance is over budget. The cash forecast counts payments separately.</p>
    <form className="group-toolbar" onSubmit={e=>{e.preventDefault();apply(day);refresh(n=>n+1);}}>
      <label>Job reporting cutoff<input type="date" required value={day} onChange={e=>setDay(e.target.value)}/></label>
      <button type="submit" className="button secondary">Show job costs</button></form>
    <ComparisonRows key={cutoff+':'+rev} {...{api,cutoff,onFailure}} onAdd={ctx.grants.includes('cost:write')?row=>{notify(false);choose(row);}:undefined}/></section>;
}
