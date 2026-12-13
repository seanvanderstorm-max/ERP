import React,{useEffect,useState} from 'react';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);

export default function SectionTicketPicker({api,ctx,job,path,field,value,onChange,onFailure}){
  const [cursor,setCursor]=useState(null),[choices,setChoices]=useState([]),[next,setNext]=useState(null);
  const [busy,setBusy]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();setBusy(true);setError('');
    async function read(){
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const page=await api.request(path+'/ticket-choices?limit=25'+(cursor?'&afterId='+encodeURIComponent(cursor):''),{signal:ctrl.signal});
      if(!Array.isArray(page?.items)||page.items.length>25||page.items.some((row,i)=>!uuid(row.id)||!uuid(row.jobId)||
        row.id<=(i?page.items[i-1].id:cursor??'')||!Number.isSafeInteger(row.number)||row.number<=0||!row.jobNumber||!row.subject||
        row.propertyId!==job.propertyId||row.branchId!==job.branchId)||
        page.nextAfterId!==null&&(!page.items.length||page.nextAfterId!==page.items.at(-1).id))throw Error('The service ticket list changed. Refresh the choices.');
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(!ctrl.signal.aborted){setChoices(old=>cursor?[...old,...page.items]:page.items);setNext(page.nextAfterId);}
    }
    read().catch(e=>{if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403){setChoices([]);onFailure(e);}}})
      .finally(()=>{if(!ctrl.signal.aborted)setBusy(false);});
    return()=>ctrl.abort();
  },[api,ctx,job,field.key,path,cursor,attempt,onFailure]);
  return <div><label>{field.label}<select aria-label={field.label} required={field.required} value={value??''} onChange={e=>onChange(e.target.value)}>
    <option value="">Select a ticket from this property</option>
    {choices.map(t=><option value={t.id} key={t.id}>{t.jobNumber} · Ticket #{t.number} · {t.subject}</option>)}</select></label>
    {busy&&<p role="status">Loading service tickets…</p>}
    {!busy&&!error&&!choices.length&&<p>No unlinked service tickets on this property.</p>}
    {error&&<p role="alert">{error} <button className="text-button" type="button" onClick={()=>setAttempt(v=>v+1)}>Retry ticket choices</button></p>}
    {next&&!error&&<button className="text-button" type="button" disabled={busy} onClick={()=>setCursor(next)}>Load more service tickets</button>}
  </div>;
}
