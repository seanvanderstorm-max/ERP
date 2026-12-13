import React from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';

export default function InventoryJobChoice({api,onFailure,branch,field,value,onChange}){
  const page=useInventoryPage(api,'/v1/operating-records/jobs',r=>{
    if(!Array.isArray(r.records))throw Error('Jobs could not be loaded.');
    return {items:r.records.filter(j=>j.branchId===branch&&j.state!=='archived'),next:r.nextCursor};
  },onFailure);
  return <div><label>{field.label}<select aria-label={field.label} required value={value?.id??''} onChange={e=>{
    const job=page.items.find(v=>v.id===e.target.value);
    onChange({[field.key]:job?{id:job.id,revision:job.revision}:null});
  }}><option value="">Select a job</option>
    {page.items.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}</select></label>
    <PageControls page={page} label="Load more job choices"/></div>;
}
