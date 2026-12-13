import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
export default function BranchClock({api,ctx,onFailure,branchId,saved,onSaved}){
 const [zone,setZone]=useState(saved?.facts.zone??'America/Chicago'),[instant,setInstant]=useState('2026-01-01T05:30:00Z');
 const path='/v1/company-start/'+branchId+'/clock',action=useAmendmentAction({api,ctx,path,onFailure});
 let preview;try{preview=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(instant));}catch{preview=null;}
 return <section><h4>Branch business date</h4><p>{saved?'Confirmed timezone · '+saved.facts.zone:'Branch timezone awaits confirmation.'}</p>
 <label>Branch timezone<input value={zone} onChange={e=>setZone(e.target.value)}/></label><label>UTC observation<input value={instant} onChange={e=>setInstant(e.target.value)}/></label><p>Local business date · {preview??'Choose a valid instant and timezone'}</p>
 {ctx.grants.includes('finance:write')&&ctx.grants.includes('finance:entity')&&<button type="button" disabled={action.locked||!preview} onClick={()=>action.commit(()=>({zone,instant,businessDate:preview,revision:saved?.revision??0,requestId:crypto.randomUUID()}),r=>r.facts?.zone===zone&&r.facts?.businessDate===preview,onSaved)}>Confirm branch timezone</button>}{action.error&&<p role="alert">{action.error}</p>}</section>;
}