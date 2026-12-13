import React,{useEffect,useRef,useState} from 'react';
import {localCalendarDay} from './lib/workspace-overview.mjs';

export default function LeadResponseReconciliation({api,onFailure,onOpen}){
 const [day,setDay]=useState(localCalendarDay),[report,setReport]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const epoch=useRef(0),zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 useEffect(()=>()=>{epoch.current++;},[]);
 async function run(more=false){
   const n=++epoch.current;setError('');setBusy(true);
   if(!more)setReport(null);
   try{
     const args=new URLSearchParams({day,zone});
     if(more){args.set('cursor',report.nextCursor);args.set('asOf',report.asOf);}
     const result=await api.request('/v1/leads-catalog/response-report?'+args);
     if(n===epoch.current)setReport(result);
   }catch(e){if(n===epoch.current){setReport(null);setError(e.message);onFailure(e);}}
   finally{if(n===epoch.current)setBusy(false);}
 }
 return <section><h3>Reconcile pipeline at cutoff</h3><form onSubmit={e=>{e.preventDefault();void run();}}>
 <label>Reporting day<input type="date" value={day} min="2000-01-01" max={localCalendarDay()} required onChange={e=>{setDay(e.target.value);setReport(null);setError('');epoch.current++;setBusy(false);}}/></label>
 <button className="button secondary" disabled={busy}>Run cutoff report</button></form>{error&&<p role="alert">{error}</p>}
 {report&&<><p>{report.day} · {report.zone} · Records entered before {new Date(report.asOf).toLocaleString()}.</p>
 <table><caption>Lead response by retained stage</caption><thead><tr><th>Stage</th><th>Leads</th><th>Contact logged</th><th>No logged contact</th><th>Ever reopened</th></tr></thead>
 <tbody>{report.groups.map(g=><tr key={g.stage}><th>{g.stage==='unknown'?'Missing history':g.stage}</th><td>{g.total}</td><td>{g.contacted}</td><td>{g.total-g.contacted}</td><td>{g.reopened}</td></tr>)}</tbody></table>
 {!report.records.length&&<p>No leads at this cutoff.</p>}
 <ul>{report.records.map(r=><li key={r.id}><button className="text-button" onClick={()=>onOpen(r.id)}>{r.title??'Lead with missing history'}</button> · {r.stage??'Missing history'} · {r.contacted?'Contact logged':'No logged contact'}{r.reopened?' · Reopened':''}</li>)}</ul>
 {report.nextCursor&&<button className="button secondary" disabled={busy} onClick={()=>run(true)}>Next report records</button>}</>}
 </section>;
}
