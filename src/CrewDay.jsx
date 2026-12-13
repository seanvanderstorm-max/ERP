import MissedCrewVisit from './MissedCrewVisit.jsx';
import React,{useEffect,useRef,useState} from 'react';
export default function CrewDay({api,onFailure,onOpen,onField,canRecordMiss,canReviewReliability}){
 const [reliability,setReliability]=useState(null);
 const [day,setDay]=useState(''),[report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 async function run(more=false){
   const request=++seq.current;setBusy(true);setError('');if(!more)setReport(null);
   const q=new URLSearchParams();if(day)q.set('day',day);if(more)q.set('cursor',report.nextCursor);
   try{const result=await api.request('/v1/production/crew-visits?'+q);
     if(request===seq.current)setReport({...result,records:more?[...report.records,...result.records]:result.records});
   }catch(e){if(request===seq.current){setError(e.message);onFailure(e);}}
   finally{if(request===seq.current)setBusy(false);}
 }
 async function review(){
   if(!day||busy)return;const request=++seq.current;setBusy(true);setError('');setReliability(null);
   try{const result=await api.request('/v1/production/crew-reliability?week='+encodeURIComponent(day));if(request===seq.current)setReliability(result);}
   catch(e){if(request===seq.current){setError(e.message);onFailure(e);}}finally{if(request===seq.current)setBusy(false);}
 }
 return <details><summary>Crew assignments by work date</summary>
 <form onSubmit={e=>{e.preventDefault();void run();}}><label>Work date<input type="date" value={day} onChange={e=>{seq.current++;setReliability(null);setDay(e.target.value);setBusy(false);setReport(null);setError('');}}/></label>
 <p>Leave the date blank for today in each approved schedule’s time zone.</p><button className="button secondary" disabled={busy}>Show crew assignments</button></form>
 {canReviewReliability&&<><button type="button" className="button secondary" disabled={busy||!day} onClick={review}>Review seven-day crew reliability</button>
 {reliability&&<section aria-label="Crew reliability"><h3>Crew plan reliability</h3><p>Seven work dates starting {reliability.week}, using the local start date of each approved crew slot.</p>
 <p>{reliability.rate===null?'No elapsed eligible visits':new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:1}).format(reliability.rate)+' attended'} · {reliability.counts.attended} attended / {reliability.eligible} eligible</p>
 <table><tbody>{Object.entries({attended:'Attended',missed:'Recorded missed',unreported:'No attendance reported',needsReview:'Conflicting evidence',cancelled:'Cancelled',rescheduled:'Rescheduled',upcoming:'Still upcoming'}).map(([k,label])=><tr key={k}><th>{label}</th><td>{reliability.counts[k]}</td></tr>)}</tbody></table>
 <p>Eligible visits include attended, missed, unreported and conflicting outcomes. Canceled, rescheduled and upcoming slots are listed separately.</p></section>}</>}
 {error&&<p role="alert">{error}</p>}{report&&<>{!report.records.length&&<p>No approved crew assignments for this work date.</p>}{report.records.map(r=><article key={r.planId}>
 <strong>{r.crew} · {r.jobNumber}</strong><p>{r.title} · {r.day} · {r.timeZone}</p>{r.intervals.map(v=><div key={v.start}><p>{new Date(v.start).toLocaleString('en-US',{timeZone:r.timeZone})} – {new Date(v.end).toLocaleString('en-US',{timeZone:r.timeZone})}</p>{canRecordMiss&&Date.parse(v.end)<=Date.now()&&<MissedCrewVisit api={api} visit={r} slot={v} onSaved={()=>run()} onFailure={onFailure}/>}</div>)}
 <button type="button" className="button secondary" onClick={()=>onOpen(r.planId)}>Open production plan</button>{onField&&r.reportId&&<button type="button" className="button secondary" onClick={()=>onField({planId:r.planId,versionId:r.versionId,day:r.day,reportId:r.reportId,reportState:r.reportState})}>{r.reportState==='draft'?'Resume daily report':'Open daily report'}</button>}{onField&&!r.reportId&&r.packages.map(w=><button key={w.key} type="button" className="button secondary" onClick={()=>onField({planId:r.planId,versionId:r.versionId,day:r.day,packageKey:w.key,packageTitle:w.title})}>Start daily report · {w.title}</button>)}</article>)}
 {report.nextCursor&&<button className="text-button" disabled={busy} onClick={()=>run(true)}>More assignments</button>}</>}</details>;
}
