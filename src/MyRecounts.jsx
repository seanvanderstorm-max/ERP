import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {countBuckets,countQuantities} from './lib/physical-stock-counts.mjs';
import {uid} from './lib/collection-applications.mjs';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import './physical-stock-counts.css';

function BlindEntry({api,ctx,onFailure,path,onSaved}){
  const [data,setData]=useState({countDate:promiseDay(),sourceReference:'',usable:'',damaged:'',quarantined:'',thirdParty:''});
  const op=useAmendmentAction({api,ctx,onFailure,path});
  const change=(key,value)=>setData(old=>({...old,[key]:value}));
  function save(e){
    e.preventDefault();
    op.commit(()=>{
      const quantities=countQuantities(data);
      return {countDate:data.countDate,sourceReference:data.sourceReference.trim(),...Object.fromEntries(Object.keys(countBuckets).map(k=>[k,quantities[k]]))};
    },(r,cmd)=>Boolean(r?.task?.status==='observed'&&r.task.observation&&Object.entries(cmd).every(([key,value])=>r.task.observation[key]===value)),
    (r,s)=>{if(!s.aborted)onSaved(r.task);});
  }
  return <form className="stock-entry" aria-label="Blind count entry" onSubmit={save}><fieldset disabled={op.locked}><legend>Observed stock</legend>
    <div className="stock-fields"><label>Count date<input type="date" required max={promiseDay()} value={data.countDate} onChange={e=>change('countDate',e.target.value)}/></label>
    <label>Count sheet reference<input maxLength={240} required value={data.sourceReference} onChange={e=>change('sourceReference',e.target.value)}/></label>
    {Object.entries(countBuckets).map(([key,label])=><label key={key}>{label}<input required inputMode="decimal" value={data[key]} onChange={e=>change(key,e.target.value)}/></label>)}
    </div></fieldset>{op.error&&<p role="alert" className="stock-error">{op.error}</p>}
    <button className="button primary" disabled={op.busy}>{op.uncertain?'Retry same count':'Submit blind count'}</button></form>;
}
function List({api,ctx,onFailure,branch}){
  const path='/v1/branches/'+branch+'/inventory-operations/mine';
  const page=useInventoryPage(api,path,r=>{
    if(!Array.isArray(r.items)||r.items.some(t=>!uid(t.id)||!t.stock||typeof t.stock.itemCode!=='string'||typeof t.stock.unit!=='string'))throw Error('The assigned recounts could not be verified.');
    return r.items;
  },onFailure);
  const [selection,setSelection]=useState(null),[saved,setSaved]=useState(null);
  const task=page.items.find(t=>t.id===selection);
  return <><div className="section-head"><h2>Assigned recounts</h2><button type="button" className="button secondary" disabled={page.busy} onClick={page.refresh}>Refresh recounts</button></div>
    {page.busy&&!page.items.length&&<p role="status">Loading assigned recounts…</p>}
    {saved&&<p role="status">Blind count submitted.</p>}
    {!page.busy&&!page.error&&!page.items.length&&<p>You have no assigned recounts in this branch.</p>}
    <ul className="stock-history">{page.items.map(t=><li key={t.id}><span>{t.stock.itemCode} · {t.stock.location}{t.stock.bin?' / '+t.stock.bin:''} · Due {t.dueDate}</span>
      <button className="text-button" type="button" onClick={()=>{setSelection(t.id);setSaved(null);}}>{t.status==='assigned'?'Enter count':'View count'}</button></li>)}</ul>
    <PageControls page={page} label="Load more assigned recounts"/>
    {task&&<section key={task.id} aria-label="Assigned recount"><h3>{task.stock.itemName} · {task.stock.unit}</h3>
      <p>{task.stock.location}{task.stock.bin?' / '+task.stock.bin:''}</p>
      {task.observation?<div role="group" aria-label="Submitted observation">
        <p>Counted {task.observation.countDate} · {task.observation.sourceReference}</p>
        <dl className="stock-evidence">{Object.entries(countBuckets).map(([key,label])=><React.Fragment key={key}><dt>{label}</dt><dd>{task.observation[key]} {task.stock.unit}</dd></React.Fragment>)}</dl>
      </div>:task.status==='assigned'&&<BlindEntry {...{api,ctx,onFailure,path:path+'/'+task.id}} onSaved={t=>{setSaved(t.id);setSelection(null);page.refresh();}}/>}
      <button type="button" className="text-button" onClick={()=>setSelection(null)}>Close recount</button></section>}</>;
}
export default function MyRecounts({api,ctx,scope,onFailure}){
  const [branch,setBranch]=useState(ctx.branchIds[0]??'');
  return <section className="card padded physical-stock-counts"><label>Recount branch<select aria-label="Recount branch" value={branch} onChange={e=>setBranch(e.target.value)}>
    {ctx.branchIds.map(id=><option key={id} value={id}>{scope?.branches?.find(b=>b.id===id)?.name??id}</option>)}</select></label>
    <p>Your counter code is <strong>{ctx.subject.slice(-8)}</strong>. The office uses this code to assign you a recount.</p>
    {branch&&<List key={branch} {...{api,ctx,branch,onFailure}}/>}</section>;
}
