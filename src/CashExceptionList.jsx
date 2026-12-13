import React,{useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {words} from './CashForecastFields.jsx';

export default function CashExceptionList({history}){
  const reports=history.filter(e=>e.action==='review_forecast_exceptions').slice().reverse();
  const [selected,select]=useState(''),[query,search]=useState(''),[limit,more]=useState(25);
  if(!reports.length)return null;
  const report=reports.find(e=>e.sha256===selected)??reports[0],r=report.result;
  const filtered=r.rows.filter(row=>[row.label,...row.issues.map(issue=>words(issue.code))].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section aria-label="Cash exceptions"><h3>Cash exceptions</h3><label>Saved aging review<select value={report.sha256}
    onChange={e=>{select(e.target.value);search('');more(25);}}>{reports.map(e=><option key={e.sha256} value={e.sha256}>{e.result.asOfOn} · Edition {e.revision}</option>)}</select></label>
    <p>{r.affectedCount} of {r.scannedCount} cash items need review as of {r.asOfOn}.</p>
    {r.reviewedOn&&<p>Source records checked on {r.reviewedOn}.</p>}
    {r.rows.length>0&&<label>Find an exception<input type="search" value={query} onChange={e=>{search(e.target.value);more(25);}}/></label>}
    {filtered.slice(0,limit).map(row=><details key={row.line.id}><summary>{row.label} · {row.dueOn} · {showCents(row.amountCents)}</summary>
      <ul>{row.issues.map((issue,i)=><li key={i}>{words(issue.code)}{issue.kind?' · '+words(issue.kind):''}
        {issue.lastReviewedOn?' · Last reviewed '+issue.lastReviewedOn:''}
        {issue.original&&<dl className="cash-values"><dt>Original edition</dt><dd>{issue.original.sha256??issue.original.versionId}</dd>
          <dt>Current edition</dt><dd>{issue.current?.sha256??issue.current?.versionId??'Unavailable'}</dd></dl>}</li>)}</ul></details>)}
    {filtered.length>limit&&<button type="button" className="text-button" onClick={()=>more(v=>v+25)}>Load more exceptions</button>}</section>;
}
