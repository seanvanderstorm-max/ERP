import React,{useCallback,useEffect,useState} from 'react';
import SectionSourceEntry from './SectionSourceEntry.jsx';
import {ReportPages,ReportSize,useRoofReport} from './RoofReportControls.jsx';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';
import {verifySection} from './lib/roof-sections.mjs';
import {verifyTimeline} from './lib/roof-section-reports.mjs';

function SectionFilter({api,ctx,base,job,value,onChange,onFailure}){
  const [after,setAfter]=useState(null),[options,setOptions]=useState([]),[next,setNext]=useState(null);
  const [loading,setLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();setLoading(true);setError('');
    async function load(){
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const data=await api.request(base+'?limit=100'+(after?'&beforeNumber='+after:''),{signal:ctrl.signal});
      if(!Array.isArray(data.items)||data.items.length>100||data.items.some((s,i)=>s.number>=(i?data.items[i-1].number:after??Infinity))||
        data.nextBeforeNumber!==null&&(!data.items.length||data.nextBeforeNumber!==data.items.at(-1).number))throw Error('Refresh the roof section choices.');
      await Promise.all(data.items.map(s=>verifySection(s,job)));await confirmDispatchScope(api,ctx,ctrl.signal);
      if(!ctrl.signal.aborted){setOptions(old=>after?[...old,...data.items]:data.items);setNext(data.nextBeforeNumber);}
    }
    load().catch(e=>{if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure(e);}})
      .finally(()=>{if(!ctrl.signal.aborted)setLoading(false);});
    return()=>ctrl.abort();
  },[api,ctx,base,job,after,onFailure,retry]);
  return <div><label>Roof section filter<select aria-label="Roof section filter" value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">All roof sections</option>
    {options.map(s=><option key={s.id} value={s.id}>{s.name} · Section {s.number}</option>)}</select></label>
    {next&&!error&&<button type="button" className="text-button" disabled={loading} onClick={()=>setAfter(next)}>Load more section choices</button>}
    {error&&<p role="alert">{error} <button type="button" onClick={()=>setRetry(x=>x+1)}>Retry section choices</button></p>}
  </div>;
}

export default function PropertyRoofHistory({api,ctx,job,base,forms,onFailure,onBack}){
  const [section,setSection]=useState(''),[kind,setKind]=useState('all'),[limit,setLimit]=useState(25),[selected,setSelected]=useState(null);
  const [cursors,setCursors]=useState([null]),cursor=cursors.at(-1);
  const params=new URLSearchParams({kind,limit:String(limit)});
  if(section)params.set('sectionId',section);if(cursor)params.set('cursor',cursor);
  const verify=useCallback(page=>verifyTimeline(page,job,kind,section,limit,cursor),[job,kind,section,limit,cursor]);
  const {page,error,refresh}=useRoofReport(api,ctx,selected?null:base+'/timeline?'+params,verify,onFailure);
  const titles=new Map(forms.map(f=>[f.kind,f.title]));
  function change(setter,value){setCursors([null]);setter(value);}
  return <section aria-label="Property roof history"><div className="section-head"><h3>Property roof history</h3>
    <button type="button" className="text-button" onClick={onBack}>Back to roof sections</button></div>
    <div hidden={Boolean(selected)}>
      <div className="protected-actions">
        <SectionFilter {...{api,ctx,job,base,onFailure}} value={section} onChange={v=>change(setSection,v)}/>
        <label>History activity<select aria-label="History activity" value={kind} onChange={e=>change(setKind,e.target.value)}>
          <option value="all">All activities</option>{forms.map(f=><option key={f.kind} value={f.kind}>{f.title}</option>)}</select></label>
        <ReportSize label="History entries per page" value={limit} onChange={n=>change(setLimit,n)}/>
        <button type="button" className="button secondary" onClick={refresh}>Refresh history</button>
      </div></div>
    {selected?<SectionSourceEntry {...{api,ctx,onFailure}} viewJobId={job.id} branchId={job.branchId} customerId={job.customerId}
      propertyId={job.propertyId} sectionId={selected.sectionId} sourceJobId={selected.sourceJobId} sourceJobNumber={selected.sourceJobNumber}
      sourceEventId={selected.event.id} sourceSha256={selected.event.sha256} backLabel="Back to property roof history" onBack={()=>setSelected(null)}/>:<>
      {error?<p role="alert">{error}</p>:!page?<p role="status">Loading property history…</p>:
        page.items.length?<div className="protected-records">{page.items.map(row=><article key={row.event.id}>
          <div><strong>{row.sectionName}</strong><p>{titles.get(row.event.kind)} · {row.sourceJobNumber} · Revision {row.event.revision}</p>
            <p>Recorded {new Date(row.event.createdAt).toLocaleString()}</p></div>
          <button type="button" className="button secondary" onClick={()=>setSelected(row)}>Open source entry</button></article>)}</div>:
          <p>No history entries match this selection.</p>}
      <ReportPages name="history" {...{cursors,setCursors}} next={page?.nextCursor}/>
    </>}
  </section>;
}
