import React,{useEffect,useState} from 'react';
import EquipmentAssetChoice from './EquipmentAssetChoice.jsx';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {equipmentReports} from './lib/equipment-reports.mjs';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {OperationResult} from './InventoryOperationSource.jsx';
import InventoryReportTable from './InventoryReportTable.jsx';

function AssetChoice({api,branch,onFailure,value,onChange}){
  return <EquipmentAssetChoice {...{api,branch,onFailure,value}} label="Report equipment" onPick={pin=>onChange(pin?.recordId??'')}/>;
}
function Paged({api,path,filter,onFailure}){
  const page=useInventoryPage(api,path,r=>{
    if(!Array.isArray(r.items)||(r.cutoff??r.asOf)!==filter)throw Error('The equipment report returned a different cutoff.');
    return r.items;
  },onFailure);
  return <>{page.busy&&<p role="status">Loading equipment report…</p>}{(!page.busy&&!page.error||page.items.length>0)&&<InventoryReportTable rows={page.items}/>}
    <PageControls page={page} label="Load more equipment report rows"/></>;
}
function Single({api,path,filter,onFailure}){
  const [result,setResult]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    const c=new AbortController();
    api.request(path,{signal:c.signal}).then(r=>{
      if((r.cutoff??r.asOf)!==filter)throw Error('The equipment report returned a different cutoff.');
      if(!c.signal.aborted)setResult(r);
    }).catch(e=>{if(!c.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure?.(e);}});
    return ()=>c.abort();
  },[api,path,filter]);
  return error?<p role="alert">{error}</p>:result?<div role="group" aria-label="Equipment report result"><OperationResult value={result}/></div>:<p role="status">Loading equipment report…</p>;
}
function Query({api,branch,report,onFailure}){
  const [asset,setAsset]=useState(''),[date,setDate]=useState(promiseDay),[at,setAt]=useState(()=>new Date().toISOString()),[query,setQuery]=useState(null),[error,setError]=useState('');
  function run(e){
    e.preventDefault();setError('');
    if(report.instant&&!Number.isFinite(Date.parse(at))){setError('Enter a complete date and time with its UTC offset.');return;}
    const filter=report.instant?new Date(at).toISOString():date;
    const path='/v1/branches/'+branch+'/equipment/'+(report.asset?asset+'/':'')+report.path+'?'+new URLSearchParams(report.instant?{at:filter}:{cutoff:filter});
    setQuery(old=>({path,filter,version:(old?.version??0)+1}));
  }
  const Result=report.paged?Paged:Single;
  return <><form onSubmit={run} aria-label={report.label}>
    {report.asset&&<AssetChoice {...{api,branch,onFailure,value:asset}} onChange={v=>{setAsset(v);setQuery(null);}}/>}
    {report.instant?<label>Report time with UTC offset<input required value={at} pattern=".+(Z|[+-][0-9]{2}:[0-9]{2})" onChange={e=>{setAt(e.target.value);setQuery(null);}}/></label>:
      <label>Equipment report cutoff<input type="date" required value={date} onChange={e=>{setDate(e.target.value);setQuery(null);}}/></label>}
    <button type="submit" className="button secondary">View equipment report</button></form>{error&&<p role="alert">{error}</p>}
    {query&&<Result key={query.version} {...{api,onFailure,...query}}/>}</>;
}
export default function EquipmentReadViews({api,branch,onFailure,ctx}){
  const [open,setOpen]=useState(false),[selected,setSelected]=useState('');
  const reports=equipmentReports.filter(r=>r.grants.every(g=>ctx.grants.includes(g)));
  const report=reports.find(r=>r.path===selected)??reports[0];
  if(!report)return null;
  return <section aria-label="Equipment reports"><button type="button" className="text-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Equipment reports</button>
    {open&&<><label>Equipment report<select value={report.path} onChange={e=>setSelected(e.target.value)}>{reports.map(r=><option key={r.path} value={r.path}>{r.label}</option>)}</select></label>
    <Query key={branch+report.path} {...{api,branch,report,onFailure}}/></>}</section>;
}
