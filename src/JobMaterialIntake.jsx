import React,{useEffect,useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';
import {handoffReportHash} from './lib/retained-report-hash.mjs';

function ReceiptEvidence({api,onFailure,pin,branch}){
  const [open,setOpen]=useState(false),[proof,setProof]=useState(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!open)return;
    const request=new AbortController();setError('');setProof(null);
    const path='/v1/material-receipts/'+pin.recordId+'/versions?limit=1&afterVersion='+(pin.revision-1);
    api.request(path,{signal:request.signal}).then(async r=>{
      const version=r.records?.[0],s=version?.snapshot,line=s?.calculation?.lines?.find(l=>l.key===pin.lineKey);
      if(!line||version.number!==pin.revision||s.id!==pin.recordId||s.branchId!==branch||s.state!=='accepted'||
         version.snapshotSha256!==pin.sha256||await handoffReportHash(s)!==pin.sha256)throw Error('The receiving document does not match the edition retained for this job cost.');
      if(!request.signal.aborted)setProof({title:s.data.title,line});
    }).catch(e=>{if(!request.signal.aborted){setError(e.message);if(e.status===401)onFailure?.(e);}});
    return ()=>request.abort();
  },[open,api,pin.recordId,pin.revision,pin.sha256,pin.lineKey,branch,attempt]);
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Receiving document · {pin.lineKey} · Edition {pin.revision}</summary>
    {open&&proof&&<div role="group" aria-label="Verified receiving document"><strong>{proof.title}</strong>
      <p>{proof.line.label} · {proof.line.received} {proof.line.unit} received · {proof.line.retained} retained</p><code>{pin.sha256}</code></div>}
    {open&&error&&<p role="alert">{error} <button type="button" onClick={()=>setAttempt(n=>n+1)}>Retry receiving document</button></p>}</details>;
}
function receivingLines(row){
  const pins=new Map();
  for(const {receipt} of row.receiptRefs??[])pins.set(receipt.sha256+'-'+receipt.lineKey,receipt);
  return [...pins.values()];
}
function Entries({api,onFailure,job}){
  const page=useInventoryPage(api,'/v1/jobs/'+job.id+'/inventory-cost-intake',r=>{
    if(!Array.isArray(r.items)||r.items.some(e=>e.jobId!==job.id))throw Error('The stock costs could not be verified for this job.');
    return r.items;
  },onFailure);
  return <>{!page.busy&&!page.error&&!page.items.length&&<p>No stock costs have been delivered to this job.</p>}
    <table aria-label="Delivered inventory costs"><thead><tr><th>Date</th><th>Cost code</th><th>Movement</th><th>Quantity</th><th>Job cost</th><th>Source</th></tr></thead>
      <tbody>{page.items.map(r=><tr key={r.id}><td>{r.effectiveDate}</td><td>{r.costCode}</td><td>{r.kind}</td><td>{r.quantity} {r.unit}</td><td>{showCents(r.amountCents)}</td>
        <td><details><summary>Valuation edition {r.source.revision}</summary><code>{r.source.recordId}</code><br/><code>{r.source.sha256}</code></details>
          {receivingLines(r).map(pin=><ReceiptEvidence key={pin.sha256+'-'+pin.lineKey} {...{api,onFailure,pin,branch:job.branchId}}/>)}</td></tr>)}</tbody></table>
    <PageControls page={page} label="Load more inventory costs"/></>;
}
export default function JobMaterialIntake({api,onFailure,jobs}){
  const [open,setOpen]=useState(false),[id,setId]=useState(''),job=jobs.find(j=>j.id===id);
  return <section aria-label="Inventory job costs"><button type="button" className="text-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Inventory job costs</button>
    {open&&<><label>Job for inventory costs<select value={id} onChange={e=>setId(e.target.value)}><option value="">Select a job</option>
      {jobs.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}</select></label>
      {job&&<Entries key={id} {...{api,job,onFailure}}/>}</>}</section>;
}
