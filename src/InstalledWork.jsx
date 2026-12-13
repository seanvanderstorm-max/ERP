import React,{useEffect,useRef,useState} from 'react';
export default function InstalledWork({api,jobId,onOpen,onFailure}){
 const [report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 async function load(more=false){
   const n=++seq.current;setBusy(true);setError('');
   try{const page=await api.request('/v1/field/jobs/'+encodeURIComponent(jobId)+'/installed-work'+(more?'?cursor='+encodeURIComponent(report.nextCursor):''));
     if(n===seq.current)setReport({...page,records:more?[...report.records,...page.records]:page.records});
   }catch(e){if(n===seq.current){setReport(null);setError(e.message);onFailure(e);}}
   finally{if(n===seq.current)setBusy(false);}
 }
 return <section aria-label="Installed field quantities"><button type="button" className="button secondary" disabled={busy} onClick={()=>load()}>Trace installed job quantities</button>
 {error&&<p role="alert">{error}</p>}{report&&<><p>{report.unclassified} accepted observations have no work classification.</p>
 {report.groups.length?<table aria-label="Installed work totals"><thead><tr><th>Approved plan and package</th><th>Installed</th><th>Unit</th></tr></thead><tbody>{report.groups.map(g=><tr key={g.planId+'/'+g.packageKey+'/'+g.unit}><th>{g.planTitle} · {g.packageKey}</th><td>{g.quantity}</td><td>{g.unit}</td></tr>)}</tbody></table>:<p>No accepted installation quantities recorded.</p>}
 {report.records.map(r=><article key={r.id}><button type="button" className="text-button" onClick={()=>onOpen(r.id)}>{r.date} · {r.title} · accepted v{r.revision}</button>{r.lines.map(l=><p key={l.packageKey}>{l.packageKey} · {l.quantity} {l.unit}</p>)}</article>)}
 {report.nextCursor&&<button type="button" disabled={busy} onClick={()=>load(true)}>More field reports</button>}</>}</section>;
}
