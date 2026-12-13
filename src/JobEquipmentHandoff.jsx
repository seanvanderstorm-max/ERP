import React,{useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';
import {OperationResult} from './InventoryOperationSource.jsx';
function Handoffs({api,onFailure,job}){
  const page=useInventoryPage(api,'/v1/branches/'+job.branchId+'/equipment/job-cost-handoffs?'+new URLSearchParams({jobId:job.id}),r=>{
    if(!Array.isArray(r.items)||r.items.some(v=>v.jobId!==job.id||!/^[0-9a-f]{64}$/.test(v.handoff?.sha256)))throw Error('The equipment cost handoffs could not be verified.');
    return r.items;
  },onFailure);
  return <>{!page.busy&&!page.error&&!page.items.length&&<p>No equipment costs have been delivered to this job.</p>}
    <table aria-label="Delivered equipment costs"><thead><tr><th>Cutoff</th><th>External cost</th><th>Internal cost</th><th>Job total</th><th>Company net</th><th>Sources</th></tr></thead>
    <tbody>{page.items.map(r=><tr key={r.handoff.recordId}><td>{r.cutoff}</td><td>{showCents(r.externalCents)}</td><td>{showCents(r.internalCents)}</td><td>{showCents(r.totalJobCents)}</td>
    <td>{showCents(r.companyNetCents)}</td><td><details><summary>View cost lines</summary><OperationResult value={r.lines}/></details></td></tr>)}</tbody></table>
    <PageControls page={page} label="Load more equipment costs"/></>;
}
export default function JobEquipmentHandoff({api,ctx,onFailure,jobs}){
  const [open,setOpen]=useState(false),[id,setId]=useState(''),job=jobs.find(j=>j.id===id);
  if(!['cost:read','finance:read','finance:entity','material-receipts:read'].every(g=>ctx.grants.includes(g)))return null;
  return <section aria-label="Equipment job costs"><button type="button" className="text-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Equipment job costs</button>
    {open&&<><label>Job for equipment costs<select value={id} onChange={e=>setId(e.target.value)}><option value="">Select a job</option>
    {jobs.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}</select></label>{job&&<Handoffs key={id} {...{api,onFailure,job}}/>}</>}</section>;
}
