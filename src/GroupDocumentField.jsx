import React,{useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {digest,uuid} from './GroupReportingFields.jsx';

function Editions({api,onFailure,jobId,onChange,value}){
  const [selected,setSelected]=useState('');
  const page=useInventoryPage(api,'/v1/cash-forecasts/sources?kind=document&jobId='+encodeURIComponent(jobId),r=>r.items,onFailure);
  const records=page.items.filter(row=>row.documentId===selected);
  return <><label>Supporting document<select required value={selected} onChange={e=>{setSelected(e.target.value);onChange(null);}}>
    <option value="">Choose a document</option>{[...new Map(page.items.map(r=>[r.documentId,r])).values()].map(r=><option key={r.documentId} value={r.documentId}>{r.label??r.documentId}</option>)}</select></label>
    {selected&&<label>Document version<select required value={value?.versionId??''} onChange={e=>{
      const row=records.find(r=>r.versionId===e.target.value);
      onChange(row&&uuid(row.versionId)&&digest(row.sha256)?{jobId,documentId:selected,versionId:row.versionId,sha256:row.sha256}:null);
    }}><option value="">Choose an edition</option>{records.map(row=><option value={row.versionId} key={row.versionId}>{row.label} · {row.sha256.slice(0,12)}</option>)}</select></label>}
    <PageControls page={page} label="Load more supporting documents"/></>;
}
export default function GroupDocumentField({api,jobs,field,value,onFailure,onChange}){
  const [jobId,select]=useState('');
  return <div><strong>{field.label}</strong><label>Supporting job<select required value={jobId} onChange={e=>{select(e.target.value);onChange(null);}}>
    <option value="">Choose a job</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}</select></label>
    {jobId&&<Editions key={jobId} {...{api,onFailure,jobId,value,onChange}}/>}</div>;
}
