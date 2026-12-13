import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';

export default function RetainageAgingReport({api,path,title,side,jobs,onFailure}) {
  const today=localCalendarDay();
  const [date,setDate]=useState(today),[job,setJob]=useState(''),[result,setResult]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[api,path]);
  function clear() {
    active.current?.abort();active.current=null;
    setResult(null);setError('');setBusy(false);
  }
  async function load(event) {
    event.preventDefault();clear();
    const controller=new AbortController();active.current=controller;setBusy(true);
    try {
      const params=new URLSearchParams({asOf:date});
      if(job)params.set('jobId',job);
      const report=await api.request(path+'?'+params,{signal:controller.signal});
      if(controller.signal.aborted)return;
      if(report.asOf!==date||report.side!==side||!Array.isArray(report.positions)||!Array.isArray(report.buckets))throw Error('Unexpected aging report. Refresh and try again.');
      setResult(report);
    } catch(e) {
      if(!controller.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}
    } finally {if(!controller.signal.aborted)setBusy(false);}
  }
  return <details className="card padded"><summary>{title}</summary>
    <form className="protected-form" onSubmit={load}>
      <label>Retainage cutoff (UTC)<input type="date" value={date} max={today} required onChange={e=>{clear();setDate(e.target.value);}}/></label>
      {jobs&&<label>Retainage job<select value={job} onChange={e=>{clear();setJob(e.target.value);}}>
        <option value="">All accessible jobs</option>{jobs.map(j=><option key={j.id} value={j.id}>{[j.number,j.name].filter(Boolean).join(' · ')||j.id}</option>)}
      </select></label>}
      <button type="submit" className="button secondary" disabled={busy}>{busy?'Loading aging…':'Run aging report'}</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {result&&<><h4>Retainage held through {result.asOf} · {signedDollars(result.totalHeldCents)}</h4>
      <p>Age starts on the effective hold date. Only approvals recorded by the end of the cutoff day count. Reductions use the oldest open amounts first.</p>
      <div className="estimate-total-grid">{result.buckets.map(b=><div key={b.key}><small>{b.label}</small><strong>{signedDollars(b.heldCents)}</strong></div>)}</div>
      {!result.positions.some(p=>p.movements.length)&&<p>No accepted hold activity through this date.</p>}
      {result.positions.filter(p=>p.movements.length>0).map(p=><section key={p.billId??p.contractId}>
        <h4>{side==='customer'?'Contract '+p.reference:p.vendorName+' · '+p.reference} · {signedDollars(p.heldCents)}</h4>
        <p>Job {jobs?.find(j=>j.id===p.jobId)?.number??p.jobId}</p>
        {p.items.length>0&&<div style={{overflowX:'auto'}}><table><caption>Outstanding amounts by origin</caption>
          <thead><tr><th>Source</th><th>Held since</th><th>Days held</th><th>Outstanding</th></tr></thead>
          <tbody>{p.items.map(item=><tr key={item.sourceId}><td>{item.sourceReference}</td><td>{item.heldSince}</td><td>{item.ageDays}</td><td>{signedDollars(item.remainingCents)}</td></tr>)}</tbody>
        </table></div>}
        <details><summary>Accepted hold activity</summary><ul>{p.movements.map(m=><li key={m.sourceId}>{m.heldSince} · {m.sourceReference} · {signedDollars(m.changeCents)} · approved {m.approvedAt.slice(0,10)} UTC</li>)}</ul></details>
      </section>)}
    </>}
  </details>;
}
