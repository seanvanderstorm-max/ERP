import React,{useEffect,useRef,useState} from 'react';
import {localCalendarDay} from './lib/workspace-overview.mjs';
export default function JobDeliveryReview({api,jobs,onOpen,onFailure}){
 const [job,setJob]=useState(''),[day,setDay]=useState(localCalendarDay),[report,setReport]=useState(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 function reset(){seq.current++;setReport(null);setError('');setBusy(false);}
 async function run(more=false){
   const request=++seq.current;setBusy(true);setError('');if(!more)setReport(null);
   try{const args=new URLSearchParams({day});if(more)args.set('cursor',report.nextCursor);
     const page=await api.request('/v1/purchasing/jobs/'+encodeURIComponent(job)+'/overdue-deliveries?'+args);
     if(request===seq.current)setReport({...page,records:more?[...report.records,...page.records]:page.records});
   }catch(e){if(request===seq.current){setError(e.message);onFailure(e);}}
   finally{if(request===seq.current)setBusy(false);}
 }
 return <details className="card padded"><summary>Overdue deliveries by job</summary>
 <form onSubmit={e=>{e.preventDefault();void run();}}>
 <label>Delivery review job<select required value={job} onChange={e=>{reset();setJob(e.target.value);}}><option value="">Select job</option>{jobs.map(j=><option value={j.id} key={j.id}>{j.number} · {j.name}</option>)}</select></label>
 <label>Windows ended before<input required type="date" value={day} onChange={e=>{reset();setDay(e.target.value);}}/></label>
 <button className="button secondary" disabled={busy||!job||!day}>Review overdue deliveries</button></form>
 {error&&<p role="alert">{error}</p>}{report&&<><p>Accepted receipts reduce the earliest promised units first. Damaged materials retained on site count as delivered.</p>
 {report.records.length>0?<table aria-label="Overdue purchase deliveries"><thead><tr>{['Order','Material','Promised by','Due units','Retained units','Overdue units'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{report.records.map(r=><tr key={r.issueId+'/'+r.lineKey}>
 <td><button className="text-button" onClick={()=>onOpen(r.purchaseId)}>{r.purchaseOrderNumber}</button> · {r.vendor}</td><td>{r.label} · {r.unit}</td><td>{r.lastDue}</td><td>{r.due}</td><td>{r.retained}</td><td>{r.overdue}</td></tr>)}</tbody></table>:
 <p>{report.nextCursor?'No overdue lines on the orders reviewed so far.':'No outstanding deliveries past the selected date.'}</p>}
 {report.nextCursor&&<button type="button" className="button secondary" disabled={busy} onClick={()=>run(true)}>Review more orders</button>}</>}</details>;
}
