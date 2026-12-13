import React,{useState} from 'react';
import {uid} from './lib/collection-applications.mjs';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';

export default function InventoryReceiptLine({api,onFailure,base,field,value,onChange}){
  const [recordId,setRecordId]=useState('');
  const page=useInventoryPage(api,base+'/receipt-lines',r=>{
    if(!Array.isArray(r.items)||r.items.some(i=>!uid(i.id)||!Number.isSafeInteger(i.revision)||!Array.isArray(i.lines)||!/^[0-9a-f]{64}$/.test(i.sha256)))
      throw Error('Accepted material receipts could not be verified.');
    return r.items;
  },onFailure);
  const record=page.items.find(r=>r.id===recordId);
  return <div><label>{field.label} document<select required aria-label={field.label+' document'} value={recordId} onChange={e=>{setRecordId(e.target.value);onChange({[field.key]:null});}}>
    <option value="">Select an accepted receipt</option>{page.items.map(r=><option key={r.id} value={r.id}>{r.title} · Edition {r.revision} · {r.id.slice(-8)}</option>)}</select></label>
    <PageControls page={page} label="Load more accepted receipts"/>
    {record&&<label>{field.label}<select required aria-label={field.label} value={value?.lineKey??''} onChange={e=>{
      onChange({[field.key]:e.target.value?{recordId:record.id,revision:record.revision,sha256:record.sha256,lineKey:e.target.value}:null});
    }}><option value="">Select a receipt line</option>{record.lines.map(l=><option key={l.key} value={l.key}>{l.label} · {l.key} · {l.retained} {l.unit} retained</option>)}</select></label>}</div>;
}
