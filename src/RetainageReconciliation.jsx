import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {reconciliationCsv} from './lib/retainage-reconciliation.mjs';

function savePack(pack,format) {
  const csv=format==='csv';
  const content=csv?reconciliationCsv(pack):JSON.stringify(pack,null,2);
  const url=URL.createObjectURL(new Blob([content],{type:csv?'text/csv;charset=utf-8':'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='retainage-'+pack.jobId+'-'+pack.asOf+'.'+format;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function RetainageReconciliation({record,ctx,api}) {
  const [open,setOpen]=useState(false),[cutoff,setCutoff]=useState(localCalendarDay);
  const [result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[api,record.id]);
  if (!ctx.grants.includes('disbursements:export')||!ctx.grants.includes('commercial-schedules:read')) return null;
  async function run(format) {
    if (active.current||!cutoff) return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);setError('');setResult(null);
    try {
      const url='/v1/contracts/'+encodeURIComponent(record.id)+'/retainage-reconciliation?asOf='+encodeURIComponent(cutoff);
      const pack=await api.request(url,{signal:controller.signal});
      if (controller.signal.aborted) return;
      if (pack?.format!=='roofus.retainage-reconciliation.v1'||pack.asOf!==cutoff||pack.contractId!==record.id||
        pack.jobId!==record.jobId||!/^[a-f\d]{64}$/.test(pack.sha256)) throw Error('The reconciliation response could not be verified.');
      if (format) savePack(pack,format);
      setResult(pack);
    } catch (e) {
      if (!controller.signal.aborted) setError(e.status===403?'Your access changed. Reopen the contract.':e.message||'Could not load the reconciliation.');
    } finally {
      if (active.current===controller) {active.current=null;setBusy(false);}
    }
  }
  return <section className="card padded">
    <h3>Retainage reconciliation</h3>
    {!open?<button className="button secondary" onClick={()=>setOpen(true)}>Open job retainage reconciliation</button>:<>
      <p>Compare the customer balance for this contract with subcontractor balances for its job at the same cutoff.</p>
      <label>Reconcile through <input type="date" value={cutoff} max={localCalendarDay()} disabled={busy}
        onChange={e=>{setCutoff(e.target.value);setResult(null);setError('');}}/></label>
      <div className="row-actions">{[[null,'Review balances'],['csv','Download aging detail CSV'],['json','Download evidence JSON']].map(([format,label])=>
        <button key={label} className="button secondary" disabled={busy||!cutoff} onClick={()=>run(format)}>{label}</button>)}</div>
      {busy&&<p role="status">Reconciling balances…</p>}
      {error&&<p role="alert">{error}</p>}
      {result&&<div className="estimate-total-grid" aria-live="polite">
        <div><small>Held by customer</small><strong>{signedDollars(result.customer.totalHeldCents)}</strong></div>
        <div><small>Held for subcontractors</small><strong>{signedDollars(result.subcontractor.totalHeldCents)}</strong></div>
      </div>}
    </>}
  </section>;
}
