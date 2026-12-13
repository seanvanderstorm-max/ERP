import React,{useState} from 'react';
import {PageControls} from './InventoryChoices.jsx';
import {useBranchEquipment} from './EquipmentAssetChoice.jsx';

function EquipmentRows({api,onFailure,branch,search}){
  const page=useBranchEquipment(api,branch,search,onFailure);
  return <>{page.busy&&!page.items.length&&<p role="status">Loading equipment…</p>}
    {!page.busy&&!page.error&&!page.items.length&&<p>No matching equipment.</p>}
    <div className="stock-register-scroll"><table aria-label="Equipment register results" className="stock-register"><thead><tr>
      {['Equipment','Serial','Ownership','Custody','Location','Condition'].map(v=><th key={v} scope="col">{v}</th>)}</tr></thead>
      <tbody>{page.items.map(e=><tr key={e.equipment.recordId}><th scope="row">{e.tag}<small>{e.name}</small></th><td>{e.serial}</td><td>{e.ownership}<small>{e.ownerReference}</small></td>
        <td>{e.custody}{e.holderId&&<small>Member {e.holderId.slice(-8)}</small>}</td><td>{e.location}</td><td>{e.condition}</td></tr>)}</tbody></table></div>
    <PageControls page={page} label="Load more equipment"/></>;
}
export default function EquipmentRegister({api,onFailure,branch}){
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[lookup,setLookup]=useState({q:'',id:0});
  return <><button type="button" className="button secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Equipment register</button>
    {open&&<section aria-label="Equipment register"><form className="stock-filters" onSubmit={e=>{e.preventDefault();setLookup(old=>({q:query.trim(),id:old.id+1}));}}>
      <label>Find equipment<input type="search" value={query} maxLength={160} placeholder="Asset tag, serial or location" onChange={e=>setQuery(e.target.value)}/></label>
      <button className="button secondary">Search equipment</button></form>
      <EquipmentRows key={lookup.id} {...{api,onFailure,branch,search:lookup.q}}/></section>}</>;
}
