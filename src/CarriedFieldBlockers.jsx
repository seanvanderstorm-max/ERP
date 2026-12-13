import React,{useEffect,useRef,useState} from 'react';
export default function CarriedFieldBlockers({api,planId,day,onOpen,onFailure}){
 const [report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 async function load(more=false){
   const n=++seq.current;setBusy(true);setError('');
   try{const q=new URLSearchParams({day});if(more)q.set('cursor',report.nextCursor);
     const page=await api.request('/v1/field/plans/'+encodeURIComponent(planId)+'/carried-blockers?'+q);
     if(n===seq.current)setReport({...page,records:more?[...report.records,...page.records]:page.records});
   }catch(e){if(n===seq.current){setReport(null);setError(e.message);onFailure(e);}}
   finally{if(n===seq.current)setBusy(false);}
 }
 return <section aria-label="Earlier site blockers"><button type="button" className="button secondary" disabled={busy} onClick={()=>load()}>Review earlier site blockers</button>
 {error&&<p role="alert">{error}</p>}{report&&<>{!report.records.length&&<p>No earlier open blockers on accepted field reports for this job.</p>}{report.records.map(b=><article key={b.recordId+'-'+b.index}><strong>{b.description}</strong><p>{b.date} · {b.kind} · {b.responsibleParty||'No responsible person recorded'}</p>{b.followUp&&<p>{b.followUp}</p>}
 <button type="button" className="text-button" onClick={()=>onOpen(b.recordId)}>Open source field report</button></article>)}{report.nextCursor&&<button type="button" disabled={busy} onClick={()=>load(true)}>More source records</button>}</>}</section>;
}
