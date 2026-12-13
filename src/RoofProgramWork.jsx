import React,{useCallback,useEffect,useState} from 'react';
import {ReportPages,ReportSize,useRoofReport} from './RoofReportControls.jsx';
import {SectionRegister} from './RoofSections.jsx';
import SectionSourceEntry from './SectionSourceEntry.jsx';
import {dueChoices,verifyProgramPage} from './lib/roof-program-work.mjs';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';

function WorkSection({api,ctx,row,onFailure,onBack,backLabel}){
  const [job,setJob]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    const ctrl=new AbortController();
    async function read(){
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const record=await api.workspaceSearchRecord('jobs',row.viewJobId);
      if(record?.id!==row.viewJobId||record.propertyId!==row.propertyId||record.branchId!==row.branchId||!ctx.branchIds.includes(record.branchId)){
        throw Error('The job or property changed. Reopen this item from the queue.');
      }
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(!ctrl.signal.aborted)setJob(record);
    }
    read().catch(e=>{if(!ctrl.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}});
    return ()=>ctrl.abort();
  },[api,ctx,row,onFailure]);
  return <section><button className="text-button" onClick={onBack}>{backLabel}</button>
    {error?<p role="alert">{error}</p>:job?<><h3>{job.number} · {job.name}</h3>
      <SectionRegister {...{api,ctx,job,onFailure}} initialSectionId={row.sectionId}/></>:<p role="status">Loading roof section…</p>}</section>;
}
export default function RoofProgramWork({api,ctx,program,title,onFailure,onBack}){
  const [asOf,setAsOf]=useState(()=>submissionCalendarDate(Date.now(),'America/Chicago'));
  const [kind,setKind]=useState('all'),[due,setDue]=useState('all'),[limit,setLimit]=useState(25);
  const [cursors,setCursors]=useState([null]),[selection,setSelection]=useState(null),[knownKinds,setKnownKinds]=useState({});
  const cursor=cursors.at(-1),params=new URLSearchParams({asOf,kind,due,limit:String(limit)});
  if(cursor)params.set('cursor',cursor);
  const verify=useCallback(page=>verifyProgramPage(page,ctx,{program,asOf,kind,due,limit,cursor}),[ctx,program,asOf,kind,due,limit,cursor]);
  const {page,error,refresh}=useRoofReport(api,ctx,asOf&&!selection?'/v1/roof-programs/'+program+'/work?'+params:null,verify,onFailure);
  useEffect(()=>{if(page)setKnownKinds(page.kinds);},[page]);
  const backLabel='Back to '+title.toLowerCase(),close=()=>setSelection(null);
  function change(setter,value){setCursors([null]);setter(value);}
  if(selection)return <section className="card padded" aria-label={title}><h2>{title}</h2>{selection.mode==='source'?
    <SectionSourceEntry {...{api,ctx,onFailure,backLabel}} {...selection.row} onBack={close}/>:
    <WorkSection {...{api,ctx,onFailure,backLabel}} row={selection.row} onBack={close}/>}</section>;
  return <section className="card padded" aria-label={title}><div className="section-head"><h2>{title}</h2>
    <button type="button" className="text-button" onClick={onBack}>Back to jobs</button></div>
    <div className="protected-actions">
      <label>Comparison date<input type="date" required value={asOf} onChange={e=>change(setAsOf,e.target.value)}/></label>
      <label>Work type<select aria-label="Work type" value={kind} onChange={e=>change(setKind,e.target.value)}>
        <option value="all">All work types</option>{Object.entries(page?.kinds??knownKinds).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
      <label>Due status<select aria-label="Due status" value={due} onChange={e=>change(setDue,e.target.value)}>
        <option value="all">All due dates</option>{Object.entries(dueChoices).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
      <ReportSize label="Items per page" value={limit} onChange={v=>change(setLimit,v)}/>
      <button className="button secondary" onClick={()=>{setCursors([null]);refresh();}}>Refresh queue</button>
    </div>
    {!asOf?<p>Choose a comparison date.</p>:error?<p role="alert">{error}</p>:!page?<p role="status">Loading work queue…</p>:
      page.items.length?<div className="protected-records">{page.items.map(row=><article key={row.kind+'-'+row.id}><div>
        <strong>{row.sectionName}</strong><p>{page.kinds[row.kind]} · {row.summary}</p>
        <p>{row.dueStatus==='undated'?dueChoices.undated:dueChoices[row.dueStatus]+' · '+row.dueOn}{row.owner?' · '+row.owner:''}</p>
        <p>Job {row.sourceJobNumber} · Section {row.sectionNumber}</p></div>
        <div className="protected-actions"><button type="button" className="button secondary" onClick={()=>setSelection({mode:'source',row})}>Open source entry</button>
          <button type="button" className="text-button" onClick={()=>setSelection({mode:'section',row})}>Open roof section</button></div>
      </article>)}</div>:<p>No work matches these filters.</p>}
    <ReportPages name="work" {...{cursors,setCursors}} next={page?.nextCursor}/>
  </section>;
}
