import React,{useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';
import CashSourceFacts from './CashSourceFacts.jsx';
import {CashSearchControls,useCashSearch} from './CashPagedSearch.jsx';

function NativeChoices({api,onFailure,kind,jobId,label,value,onChange,required}){
  const [filter,setFilter]=useState('');
  const params=new URLSearchParams({kind});
  if(jobId)params.set('jobId',jobId);
  const page=useInventoryPage(api,'/v1/cash-forecasts/sources?'+params,r=>{
    if(!Array.isArray(r.items)||r.items.some(row=>!row.id||typeof row.label!=='string'||typeof row.pin!=='object'||!row.pin))throw Error('The forecast source list could not be verified.');
    return r.items;
  },onFailure);
  const search=useCashSearch(api,'/v1/cash-forecasts/sources?'+params,onFailure);
  const pool=search.query?search.items:page.items;
  const matches=pool.filter(row=>row.label.toLowerCase().includes(filter.trim().toLowerCase()));
  const chosen=pool.find(row=>Object.entries(value??{}).length>0&&Object.entries(value).every(([k,v])=>JSON.stringify(v)===JSON.stringify(row.pin[k])));
  return <><label>Filter loaded {label.toLowerCase()} choices<input type="search" value={filter}
    onChange={e=>{setFilter(e.target.value);search.clear();onChange(null);}}/></label>
    <CashSearchControls search={search} draft={filter} buttonLabel="Search all source choices"/>
    <label>{label}<select aria-label={label} required={required} value={chosen?.id??''} onChange={e=>{const row=pool.find(item=>item.id===e.target.value);onChange(row?.pin??null,row??null);}}>
      <option value="">Choose a source</option>{matches.map(row=><option value={row.id} key={row.id}>{row.label}</option>)}</select></label>
    {!page.busy&&!page.error&&!matches.length&&<p role="status">No matching sources on these pages.</p>}
    {!search.query&&<PageControls page={page} label={'Load more '+label.toLowerCase()+' sources'}/>}
    {chosen&&<CashSourceFacts row={chosen}/>}</>;
}
export default function CashSourcePicker({api,onFailure,field,plan,values,jobs,onChange}){
  const [jobId,setJob]=useState('');
  const kind=field.sourceKind;
  const line=plan?.lines?.find(row=>row.id===values.line?.id);
  const inferred=kind==='promise'?line?.source?.jobId:null;
  const needsJob=['invoice','bill','promise','milestone','purchase','contract'].includes(kind);
  const selected=inferred||jobId;
  return <div className="cash-evidence">
    {needsJob&&!inferred&&<label>Source job<select required aria-label="Source job" value={jobId} onChange={e=>{setJob(e.target.value);onChange(null);}}>
      <option value="">Choose a job</option>{jobs.map(job=><option key={job.id} value={job.id}>{job.number} · {job.name}</option>)}</select></label>}
    {(!needsJob||selected)&&<NativeChoices key={kind+':'+selected} {...{api,onFailure,kind,jobId:selected,label:field.label,value:values[field.key],onChange,required:!field.optional}}/>}
  </div>;
}
