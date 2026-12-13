import React,{useRef,useState} from 'react';

export default function LeadCallbackHandoff({record,owners,ctx,api,onSaved,onFailure}){
 const [recipient,setRecipient]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
 const [dueDate,setDueDate]=useState(''),[reason,setReason]=useState('');
 const pending=useRef(null),target=record.pendingCallbackOwnerId;
 if(!ctx.grants.includes('leads:update')||['won','lost'].includes(record.stageCode)||!record.nextAction)return null;
 const eligible=owners.filter(owner=>owner.id!==record.ownerId&&owner.branchIds.includes(record.branchId));
 async function send(action){
   if(busy)return;
   const payload=action==='offer'?{recipientId:recipient}:action==='reschedule'?{dueDate,reason,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}:{};
   pending.current??={action,payload,key:crypto.randomUUID()};
   const command=pending.current;setBusy(true);setError('');
   try{await api.leadCallback(record,command.action,command.payload,command.key);pending.current=null;onSaved();}
   catch(e){setError(e.message);setConflict(e.status===409);if(e.status>0&&e.status<500)pending.current=null;onFailure(e);}
   finally{setBusy(false);}
 }
 const locked=busy||!!pending.current||conflict;
 return <section className="card padded"><h2>Callback handoff</h2><p>{record.nextAction}{record.dueDate?' · '+record.dueDate:''}</p>
 {error&&<p role="alert">{error}</p>}
 {pending.current&&!busy?<button className="button secondary" onClick={()=>send(pending.current.action)}>Retry callback handoff</button>:conflict?<button className="button secondary" onClick={onSaved}>Refresh callback</button>:target?<><p>Awaiting {owners.find(o=>o.id===target)?.label??'assigned teammate'}</p>
 {ctx.subject===target&&<button className="button primary" disabled={locked} onClick={()=>send('accept')}>Accept callback</button>}
 <button className="button secondary" disabled={locked} onClick={()=>send('cancel')}>Cancel handoff</button></>:<form onSubmit={e=>{e.preventDefault();void send('offer');}}>
 <label>Callback recipient<select aria-label="Callback recipient" required value={recipient} disabled={locked} onChange={e=>setRecipient(e.target.value)}><option value="">Select a teammate</option>{eligible.map(o=><option value={o.id} key={o.id}>{o.label}</option>)}</select></label>
 <button className="button primary" disabled={!recipient||locked}>Request callback handoff</button></form>}
 {!target&&record.dueDate&&<details><summary>Reschedule callback</summary><form onSubmit={e=>{e.preventDefault();void send('reschedule');}}>
 <fieldset disabled={locked}><label>New callback date<input type="date" required max="2099-12-31" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>
 <label>Reason for moving callback<textarea required maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label></fieldset>
 <button className="button secondary" disabled={locked||dueDate<=record.dueDate||!reason.trim()}>Save new callback date</button></form></details>}
 </section>;
}
