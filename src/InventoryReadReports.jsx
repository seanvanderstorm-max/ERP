import React,{useState} from 'react';
import InventoryJobChoice from './InventoryJobChoice.jsx';
import InventoryReportTable from './InventoryReportTable.jsx';
import {useInventoryPage,PageControls} from './InventoryChoices.jsx';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {inventoryReports} from './lib/inventory-reports.mjs';

function ReportPage({api,onFailure,path,cutoff}){
  const page=useInventoryPage(api,path,r=>{
    if(r.cutoff!==cutoff||r.financialEffect!=='none'||!Array.isArray(r.rows))throw Error('The inventory report could not be verified.');
    return {items:r.rows,next:r.nextAfterId};
  },onFailure);
  return <div aria-live="polite">{page.busy&&<p>Loading report…</p>}
    {(page.items.length>0||!page.busy&&!page.error)&&<InventoryReportTable rows={page.items}/>}
    <PageControls page={page} label="Load more report rows"/></div>;
}
function ReportQuery({api,onFailure,base,branch,report}){
  const [cutoff,setCutoff]=useState(promiseDay),[job,setJob]=useState(null),[search,setSearch]=useState(null);
  function show(e){
    e.preventDefault();
    const q=new URLSearchParams({cutoff});
    if(report.job){if(!job)return;q.set('jobId',job.id);q.set('jobRevision',String(job.revision));}
    setSearch({path:base+'/'+report.path+'?'+q,cutoff,revision:(search?.revision??0)+1});
  }
  return <><form onSubmit={show} aria-label={report.title}>
    {report.job&&<InventoryJobChoice {...{api,onFailure,branch}} field={{label:'Report job',key:'job'}} value={job} onChange={v=>{setJob(v.job);setSearch(null);}}/>}
    <label>Report cutoff<input type="date" required value={cutoff} onChange={e=>{setCutoff(e.target.value);setSearch(null);}}/></label>
    <button type="submit" className="button secondary">View report</button></form>
    {search&&<ReportPage key={search.revision} {...{api,onFailure,path:search.path,cutoff:search.cutoff}}/>}</>;
}
export default function InventoryReadReports(props){
  const [open,setOpen]=useState(false),[path,setPath]=useState(inventoryReports[0].path);
  const report=inventoryReports.find(r=>r.path===path);
  return <section aria-label="Inventory reports"><button type="button" className="text-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Inventory reports</button>
    {open&&<><label>Report<select value={path} onChange={e=>setPath(e.target.value)}>{inventoryReports.map(r=><option key={r.path} value={r.path}>{r.title}</option>)}</select></label>
    <ReportQuery key={props.branch+path} report={report} {...props}/></>}</section>;
}
