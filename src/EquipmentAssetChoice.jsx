import React,{useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {uid} from './lib/collection-applications.mjs';

export function useBranchEquipment(api,branch,search,onFailure){
  const path='/v1/branches/'+branch+'/equipment?'+new URLSearchParams({search});
  return useInventoryPage(api,path,r=>{
    if(!Array.isArray(r.items)||r.items.some(row=>!uid(row.equipment?.recordId)||!Number.isSafeInteger(row.equipment.revision)||row.equipment.revision<1||!/^[0-9a-f]{64}$/.test(row.equipment.sha256)||['tag','serial','name','location','custody','condition'].some(k=>typeof row[k]!=='string')))
      throw Error('The equipment register returned an invalid edition.');
    return r.items;
  },onFailure);
}

function Choices({api,branch,search,onFailure,label,value,onPick,required,editing}){
  const page=useBranchEquipment(api,branch,search,onFailure);
  return <><label>{label}<select aria-label={label} required={required} disabled={editing} value={value??''} onChange={e=>{
    const row=page.items.find(item=>item.equipment.recordId===e.target.value);
    onPick(row?.equipment??null);
  }}><option value="">Select equipment</option>{page.items.map(row=><option key={row.equipment.recordId} value={row.equipment.recordId}>
    {row.tag} · {row.serial} · {row.name} · {row.location} · {row.custody.replaceAll('_',' ')} · {row.condition.replaceAll('_',' ')} · Edition {row.equipment.revision}
  </option>)}</select></label>
    {!editing&&page.busy&&!page.items.length&&<p role="status">Loading equipment…</p>}
    {!editing&&!page.busy&&!page.error&&!page.items.length&&<p role="status">No matching equipment.</p>}
    {!editing&&<PageControls page={page} label={'Load more choices for '+label.toLowerCase()}/>}</>;
}

export default function EquipmentAssetChoice({api,branch,onFailure,label,value,onPick,required=true}){
  const [draft,setDraft]=useState(''),[applied,setApplied]=useState('');
  const editing=draft.trim()!==applied;
  function search(){setApplied(draft.trim());}
  return <div><label>Find {label.toLowerCase()} by tag or serial<input type="search" maxLength={160} value={draft}
    onChange={e=>{setDraft(e.target.value);if(value)onPick(null);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();search();}}}/></label>
    <button type="button" className="text-button" onClick={search}>Search {label.toLowerCase()} choices</button>
    <Choices key={branch+'|'+applied} {...{api,branch,onFailure,label,value,onPick,required,editing}} search={applied}/></div>;
}
