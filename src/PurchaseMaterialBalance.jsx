import React,{useEffect,useRef,useState} from 'react';
export default function PurchaseMaterialBalance({api,issue,onFailure,canReviewBookings}){
 const [bookings,setBookings]=useState(null);
 const [report,setReport]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),sequence=useRef(0);
 useEffect(()=>()=>{sequence.current++;},[]);
 async function load(){
   const request=++sequence.current;setError('');setReport(null);setBusy(true);
   try{const value=await api.request('/v1/purchasing/issuances/'+encodeURIComponent(issue.id)+'/line-balances');if(request===sequence.current)setReport(value);}
   catch(e){if(request===sequence.current){setError(e.message);onFailure(e);}}
   finally{if(request===sequence.current)setBusy(false);}
 }
 async function checkBookings(){
   const request=++sequence.current;setBusy(true);setError('');setBookings(null);
   try{const result=await api.request('/v1/purchasing/issuances/'+encodeURIComponent(issue.id)+'/affected-bookings');if(request===sequence.current)setBookings(result.records);}
   catch(e){if(request===sequence.current){setError(e.message);onFailure(e);}}
   finally{if(request===sequence.current)setBusy(false);}
 }
 return <section aria-label="Material balance">{canReviewBookings&&<button type="button" className="button secondary" disabled={busy} onClick={checkBookings}>Check affected crew bookings</button>}
 {bookings&&<div>{bookings.length===0?<p>No approved booking depends on a corrected shortage for this order.</p>:bookings.map((b,i)=><article key={b.planId+'-'+i}><strong>{b.title} · v{b.revision}</strong>
 <p>{b.material} · {b.required} {b.unit} required · {b.currentUsable} usable after correction · {b.approvedUsable} at approval</p>
 {b.intervals.map(v=><p key={v.start}>{new Date(v.start).toLocaleString('en-US',{timeZone:b.zone})} – {new Date(v.end).toLocaleString('en-US',{timeZone:b.zone})} · {b.zone}</p>)}</article>)}</div>}<button type="button" className="button secondary" disabled={busy} onClick={load}>Review order line balances</button>
 {error&&<p role="alert">{error}</p>}{report&&<><h4>Material balance by issued line</h4>
 <table aria-label="Material balance by issued line"><thead><tr><th>Material</th><th>Ordered</th><th>Retained on delivery</th><th>Still unreceived</th><th>Reviewed shortages</th></tr></thead>
 <tbody>{report.lines.map(l=><tr key={l.key}><th>{l.label} · {l.unit}</th><td>{l.ordered}</td><td>{l.retained}</td><td>{l.unreceived}</td>
 <td>{l.shortages.length?<ul>{l.shortages.map(s=><li key={s.caseId}>{s.title} · {s.remedy.replaceAll('_',' ')} · {s.resolved} {l.unit} · v{s.revision}</li>)}</ul>:'None'}</td></tr>)}</tbody></table>
 <details><summary>Trace materials from PO to job</summary><p>{report.purchaseOrderNumber} · issued edition {report.purchaseRevision} · job {report.jobNumber}</p>
 {report.slips.map(s=><p key={s.id}>{s.reference} · {s.deliveredOn} · accepted receipt v{s.revision}</p>)}
 <table aria-label="Material return trace"><thead><tr><th>Material</th><th>Originally retained</th><th>Dispatched back</th><th>Supplier confirmed</th><th>Remaining at job after returns</th></tr></thead>
 <tbody>{report.lines.map(l=><tr key={l.key}><th>{l.label} · {l.unit}</th><td>{l.retained}</td><td>{l.dispatched}</td><td>{l.supplierReceived}</td><td>{l.atJobAfterReturns}</td></tr>)}</tbody></table>
 <p>Remaining at job here reflects deliveries and returns. Installation and other stock movements are tracked separately.</p></details>
 <p>Still unreceived uses accepted physical receipts. Reviewing a shortage does not deliver material. An accepted replacement receipt counts once.</p></>}</section>;
}
