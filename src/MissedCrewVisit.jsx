import React,{useRef,useState} from 'react';
export default function MissedCrewVisit({api,visit,slot,onSaved,onFailure}){
 const [open,setOpen]=useState(false),[reason,setReason]=useState('weather'),[notes,setNotes]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),pending=useRef(null);
 const outcome=slot.outcome,missed=outcome&&outcome.reason!=='withdrawn';
 async function submit(e){
   e.preventDefault();if(busy)return;setBusy(true);setError('');
   pending.current??={key:crypto.randomUUID(),payload:{versionId:visit.versionId,start:slot.start,revision:outcome?.revision??0,reason:missed?'withdrawn':reason,notes}};
   try{const {payload,key}=pending.current;await api.mutate('/v1/production/'+encodeURIComponent(visit.planId)+'/visit-outcomes',{payload,headers:{'idempotency-key':key}});pending.current=null;setOpen(false);setNotes('');await onSaved();}
   catch(e){if(e.status&&e.status<500)pending.current=null;setError(e.message);onFailure(e);}
   finally{setBusy(false);}
 }
 return <section>{missed&&<p>Missed visit · {outcome.reason} · {outcome.notes}</p>}{error&&<p role="alert">{error}</p>}
 {open?<form onSubmit={submit}><fieldset disabled={busy||!!pending.current}>{!missed&&<label>Missed visit reason<select value={reason} onChange={e=>setReason(e.target.value)}><option value="weather">Weather</option><option value="access">Access</option><option value="other">Other</option></select></label>}
 <label>Visit explanation<textarea required maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label></fieldset>
 <button className="button secondary" disabled={busy}>{pending.current?'Retry original visit update':'Save visit outcome'}</button><button type="button" className="text-button" disabled={busy||!!pending.current} onClick={()=>setOpen(false)}>Cancel</button></form>:
 <button className="text-button" onClick={()=>setOpen(true)}>{missed?'Withdraw missed visit':'Record missed visit'}</button>}</section>;
}
