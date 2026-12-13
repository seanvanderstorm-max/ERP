import React,{useEffect,useRef,useState} from 'react';
import {hasSearchAccess} from './lib/business-search-kinds.mjs';
const url='/v1/me/business-lists';
export default function PersonalBusinessLists({api,ctx,query,names,onFailure,onOpen}){
 const kinds=Object.keys(names).filter(k=>hasSearchAccess(ctx,k)),[open,setOpen]=useState(false),[name,setName]=useState(''),[kind,setKind]=useState(kinds[0]??''),[branch,setBranch]=useState(''),
  [page,setPage]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),pending=useRef(null),generation=useRef(0),locked=useRef(false);
 useEffect(()=>()=>{generation.current++;},[]);
 async function run(work){
  if(locked.current)return;locked.current=true;const n=generation.current;setBusy(true);setError('');
  try{await work(()=>n===generation.current);}catch(e){if(n===generation.current){setError(e.message);if(e.status===401||e.status===403)onFailure(e);}}
  finally{locked.current=false;if(n===generation.current)setBusy(false);}
 }
 async function list(ok,more=false){if(!more)setRestored(null);const r=await api.request(url+(more?'?after='+encodeURIComponent(page.next):''));if(ok())setPage({...r,items:more?[...page.items,...r.items]:r.items});}
 const [restored,setRestored]=useState(null),[editing,setEditing]=useState(null);
 async function change(ok,replace){
  const v=editing.original,payload={revision:v.revision,name:editing.name.trim(),...(replace?{criteria:{kind,branch:branch||null,query}}:{})};
  try{const r=await api.mutate(url+'/'+v.id,{method:'PATCH',payload});if(r.id!==v.id||r.name!==payload.name)throw Error('Refresh to verify the updated personal list.');
   if(ok()){setEditing(null);setRestored(null);await list(ok);}}
  catch(e){if(ok()&&e.status===409)setEditing(old=>({...old,conflict:true}));throw e;}
 }
 async function remove(ok){
  const v=editing.original;try{const r=await api.mutate(url+'/'+v.id,{method:'DELETE',payload:{revision:v.revision}});
   if(r.id!==v.id||r.removed!==true)throw Error('Refresh to confirm removal.');if(ok()){setEditing(null);setRestored(null);await list(ok);}}
  catch(e){if(ok()&&e.status===409)setEditing(old=>({...old,conflict:true,removing:false}));throw e;}
 }
 async function reloadEdit(ok){
  const r=await api.request(url+'/'+editing.original.id);if(ok())setEditing({...editing,original:r,conflict:false,latest:r.name});
 }
 async function restore(ok,v,more=false){
  if(!more)setRestored(null);const r=await api.mutate(url+'/'+v.id+'/results',{payload:{revision:v.revision,...(more?{after:restored.nextCursor}:{})}});
  if(r.id!==v.id||r.revision!==v.revision||r.kind!==v.criteria.kind)throw Error('Refresh the register and reopen the saved list.');
  if(ok())setRestored({...r,list:v,items:more?[...restored.items,...r.items]:r.items});
 }
 async function save(ok){
  const body={name:name.trim(),query,kind,branch:branch||null},fingerprint=JSON.stringify(body);
  if(pending.current?.fingerprint!==fingerprint)pending.current={fingerprint,id:crypto.randomUUID()};
  const record=await api.mutate(url,{payload:{...body,id:pending.current.id}});if(record.id!==pending.current.id)throw Error('Refresh the list register to confirm the save.');
  if(ok()){pending.current=null;setName('');await list(ok);}
 }
 return <section aria-label="Personal business lists"><button type="button" className="button secondary" aria-expanded={open} disabled={busy} onClick={()=>{setOpen(!open);if(!open)run(list);}}>My business lists</button>
 {open&&<><fieldset disabled={busy}><label>List name<input aria-label="List name" value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label>
 <label>List category<select aria-label="List category" value={kind} onChange={e=>{setKind(e.target.value);setBranch('');}}>{kinds.map(k=><option key={k} value={k}>{names[k]}</option>)}</select></label>
 {!['customers','properties'].includes(kind)&&<label>List branch<select aria-label="List branch" value={branch} onChange={e=>setBranch(e.target.value)}><option value="">All accessible branches</option>{ctx.branchIds.map(b=><option key={b} value={b}>{b}</option>)}</select></label>}
 <button type="button" disabled={!name.trim()||query.length<2||query.length>100||!kind} onClick={()=>run(save)}>Save personal list</button></fieldset>
 {error&&<p role="alert">{error}</p>}{page&&<ul>{page.items.map(v=><li key={v.id}><strong>{v.name}</strong> · {names[v.criteria.kind]??'Restricted'} · {v.criteria.query} {v.needsReview?<span>Saved filters need review</span>:<button type="button" disabled={busy} onClick={()=>run(ok=>restore(ok,v))}>Restore {v.name}</button>} <button type="button" disabled={busy} onClick={()=>{setRestored(null);setEditing({original:v,name:v.name});}}>{v.needsReview?'Choose new filters for':'Edit'} {v.name}</button></li>)}</ul>}
 {editing&&<fieldset disabled={busy}><legend>Edit saved list</legend><label>Updated list name<input aria-label="Updated list name" value={editing.name} maxLength={120} onChange={e=>setEditing({...editing,name:e.target.value})}/></label>
 {editing.conflict?<button type="button" onClick={()=>run(reloadEdit)}>Load current list and keep my edits</button>:<>
 {editing.latest&&<p>Current saved name · {editing.latest} · Revision {editing.original.revision}</p>}
 {!editing.original.needsReview&&<button type="button" onClick={()=>run(ok=>change(ok,false))}>Save list name</button>}
 <button type="button" disabled={query.length<2} onClick={()=>run(ok=>change(ok,true))}>Replace with current filters</button></>}
 {!editing.conflict&&(editing.removing?<><p>Remove “{editing.original.name}” from your saved lists?</p><button type="button" onClick={()=>run(remove)}>Confirm list removal</button></>:<button type="button" onClick={()=>setEditing({...editing,removing:true})}>Remove this list</button>)}
 <button type="button" onClick={()=>setEditing(null)}>Cancel list edit</button></fieldset>}
 {restored&&<section aria-label="Restored personal list"><h4>{restored.list.name}</h4>{restored.items.length?restored.items.map(r=><p key={r.id}><button type="button" onClick={()=>onOpen(restored.kind,r)}>{r.name??r.displayName??r.addressLine1}</button></p>):<p>No current records match this list.</p>}
 {restored.nextCursor&&<button type="button" disabled={busy} onClick={()=>run(ok=>restore(ok,restored.list,true))}>More matching records</button>}</section>}
 {page?.next&&<button type="button" disabled={busy} onClick={()=>run(ok=>list(ok,true))}>More saved lists</button>}</>}</section>;
}