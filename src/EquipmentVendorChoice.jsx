import React from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
export default function EquipmentVendorChoice({api,onFailure,branch,field,value,onChange}){
  const page=useInventoryPage(api,'/v1/purchasing/vendors',r=>{
    if(!Array.isArray(r.records))throw Error('The supplier register could not be loaded.');
    return {items:r.records.filter(v=>v.branchId===branch&&(v.state==='active'||v.data?.state==='active')),next:r.nextCursor};
  },onFailure);
  return <div><label>{field.label}<select required aria-label={field.label} value={value?.id??''} onChange={e=>{
    const v=page.items.find(r=>r.id===e.target.value);onChange({[field.key]:v?{id:v.id,revision:v.revision}:null});
  }}><option value="">Select an active supplier</option>{page.items.map(v=><option key={v.id} value={v.id}>{v.data.name} · Edition {v.revision}</option>)}</select></label>
    <PageControls page={page} label="Load more suppliers"/></div>;
}
