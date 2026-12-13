import React,{useEffect,useState,useRef} from 'react';
import {localCalendarDay} from './lib/workspace-overview.mjs';
const reviews={recurring:"Recurring service calendar reconciliation",firstvisit:"First-visit resolution",uncoveredquotes:"Uncovered service quotes",renewalcalls:"Undecided renewal follow-ups",conversations:"Renewal conversations",expirations:"Expiring agreements by owner",inspectionvisits:"Warranty visit evidence",inspections:"Warranty inspections due",classification:"Callback and paid service decisions",repeat:'Repeat service calls'};
export default function SectionOperationsReview({api,base,section,onFailure}){
 const [kind,setKind]=useState('repeat'),[day,setDay]=useState(()=>localCalendarDay()),[view,setView]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 async function load(more){
  const token=++seq.current;setBusy(true);setError('');try{
   const q=new URLSearchParams({kind,day,...(more?{after:view.next,revision:String(view.revision)}:{})});
   const r=await api.request(base+'/'+section.id+'/service-review?'+q);
   if(r.sectionId!==section.id||r.revision!==section.revision||r.kind!==kind||r.day!==day)throw Error('Reopen the roof section to load its current activity.');
   if(token===seq.current)setView({...r,items:more?[...view.items,...r.items]:r.items});
  }catch(e){if(token===seq.current){setView(null);setError(e.message);if(e.status===401||e.status===403)onFailure(e);}}
  finally{if(token===seq.current)setBusy(false);}
 }
 return <section aria-label="Section activity report"><fieldset disabled={busy}><label>Section report<select aria-label="Section report" value={kind} onChange={e=>{setKind(e.target.value);setView(null);}}>{Object.entries(reviews).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>Section review date<input type="date" value={day} onChange={e=>{setDay(e.target.value);setView(null);}}/></label>
 <button type="button" className="button secondary" onClick={()=>load(false)}>Review section activity</button></fieldset>{error&&<p role="alert">{error}</p>}
 {view&&<><h4>{reviews[view.kind]}</h4><p>{view.total} records</p>{view.items.map(r=><article key={r.id}><strong>{r.label}</strong><p>{r.date}</p><p>{r.source}</p></article>)}{view.next&&<button type="button" disabled={busy} onClick={()=>load(true)}>More section activity</button>}</>}</section>;
}