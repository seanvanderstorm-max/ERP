import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import WorkpaperHistory from './WorkpaperHistory.jsx';
import {authenticObligation,blankObligation,obligationCommand,obligationPath,validObligationView,verifyObligationSource} from './lib/wip-obligations.mjs';
import {same,validPin} from './lib/collection-applications.mjs';

function WorkComponents({items}){return items.length?<ul>{items.map(v=><li key={v.code}><strong>{v.code} · {v.locator}</strong><p style={{whiteSpace:'pre-wrap'}}>{v.wording}</p></li>)}</ul>:<p>None.</p>;}
export function ObligationEdition({api,ctx,job,event,onFailure}){
  const [fact,setFact]=useState(null),path=event.facts.apiPath,action=useAmendmentAction({api,ctx,path,onFailure});
  async function open(signal){
    const r=await api.request(path,{signal});if(!await verifyObligationSource(event,r?.event,job))throw Error('The assigned clauses could not be tied to this obligation edition.');
    if(!signal.aborted)setFact(r.event);
  }
  return <section aria-label={'Obligation edition '+event.revision}><h5>Obligation edition {event.revision}</h5>
    <p>{event.base.contractReference} · Contract facts revision {event.facts.revision} · Recorded by {event.actor}</p>
    {event.data.reason&&<p>Revision reason · {event.data.reason}</p>}
    {event.data.obligations.map(o=><article key={o.code}><h6>{o.code} · {o.title}</h6><p style={{whiteSpace:'pre-wrap'}}>{o.description}</p>
      <p>Assigned work · {o.workCodes.join(', ')}</p></article>)}
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(open)}>Open assigned source clauses</button>
    {action.error&&<p role="alert">{action.error}</p>}
    {fact&&<section aria-label="Assigned source clauses"><h6>Assigned source clauses</h6>
      {event.data.obligations.map(o=><div key={o.code}><h6>{o.code} · {o.title}</h6>
        <WorkComponents items={o.workCodes.map(k=>fact.data.clauses.find(v=>v.code===k))}/></div>)}
      <p>Unassigned when saved</p><WorkComponents items={event.data.unassigned}/><p>Cited contract facts SHA-256 <code>{fact.sha256}</code></p></section>}
  </section>;
}
function Obligations({api,ctx,job,report,reload,onFailure}){
  const path=obligationPath(job),action=useAmendmentAction({api,ctx,path,onFailure});
  const initial=()=>report.currentObligations.length?report.currentObligations.map(v=>({...v,workCodes:[...v.workCodes]})):[blankObligation(1)];
  const [rows,setRows]=useState(initial),[reason,setReason]=useState(''),[editing,setEditing]=useState(()=>report.canSave&&!report.sourceCurrent);
  function set(i,key,value){setRows(current=>current.map((v,n)=>i===n?{...v,[key]:value}:v));}
  function add(){let n=1;while(rows.some(v=>v.code==='OBL-'+n))n++;setRows([...rows,blankObligation(n)]);}
  function submit(e){e.preventDefault();action.commit(()=>obligationCommand(report,rows,reason),(r,cmd)=>{const v=r?.event;return validPin(v)&&v.jobId===job.id&&v.branchId===job.branchId&&v.customerId===job.customerId&&
    v.action===cmd.action&&v.revision===cmd.expectedRevision+1&&v.previousSha256===cmd.expectedSha256&&v.facts?.revision===cmd.factsRevision&&v.facts.sha256===cmd.factsSha256&&
    same(v.data?.obligations,cmd.obligations)&&v.data.reason===cmd.reason;},async(_,signal)=>{setEditing(false);await reload(signal);},reload);}
  return <><section aria-label="Current assigned obligations"><h5>Current assigned obligations</h5>
    {report.currentObligations.length===0&&!(report.sourceCurrent&&report.latestRestricted)&&<p>No work components are currently assigned.</p>}
    {report.sourceCurrent&&report.latest&&<ObligationEdition event={report.latest} {...{api,ctx,job,onFailure}}/>}</section>
    {!(report.sourceCurrent&&report.latestRestricted)&&<section aria-label="Unassigned work components"><h5>Unassigned work components</h5><WorkComponents items={report.unassigned}/></section>}
    {report.latest&&!report.sourceCurrent&&<section aria-label="Previous obligation assignment"><p>The saved assignment cites earlier contract facts. Review the current work components before assigning them.</p>
      <ObligationEdition event={report.latest} {...{api,ctx,job,onFailure}}/></section>}
    {report.latestRestricted&&<p>Private signed source access is required to read the preceding obligation assignment.</p>}
    {!report.facts&&<p>Record contract facts from a verified signed contract to identify work components.</p>}
    {report.facts&&<p>Current contract facts revision {report.facts.revision} · <code>{report.facts.sha256}</code></p>}
    {report.canSave&&!editing&&<button type="button" className="button secondary" disabled={action.locked} onClick={()=>{setRows(initial());setReason('');setEditing(true);}}>Edit performance obligations</button>}
    {editing&&report.canSave&&<form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>Assign promised work</legend>
      {rows.map((o,i)=><fieldset key={i}><legend>Obligation {i+1}</legend>
        <label>Obligation code {i+1}<input required maxLength={40} value={o.code} onChange={e=>set(i,'code',e.target.value)}/></label>
        <label>Obligation title {i+1}<input required maxLength={200} value={o.title} onChange={e=>set(i,'title',e.target.value)}/></label>
        <label>Promised work {i+1}<textarea required maxLength={1000} rows={3} value={o.description} onChange={e=>set(i,'description',e.target.value)}/></label>
        {report.workComponents.map(w=><label key={w.code}><input type="checkbox" aria-label={'Assign '+w.code+' to obligation '+(i+1)}
          checked={o.workCodes.includes(w.code)} disabled={rows.some((v,n)=>n!==i&&v.workCodes.includes(w.code))}
          onChange={e=>set(i,'workCodes',e.target.checked?[...o.workCodes,w.code]:o.workCodes.filter(k=>k!==w.code))}/>{w.code} · {w.locator} · {w.wording}</label>)}
        <button type="button" className="text-button" onClick={()=>setRows(rows.filter((_,n)=>n!==i))}>Remove obligation {i+1}</button></fieldset>)}
      <button type="button" className="text-button" onClick={add}>Add performance obligation</button>
      {report.revision>0&&<label>Obligation revision reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
    </fieldset><button className="button primary" disabled={action.busy||!report.revision&&!rows.length}>{action.uncertain?'Retry exact obligation edition':'Save performance obligations'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setEditing(false)}>Cancel obligation changes</button></form>}
    {action.error&&<p role="alert">{action.error}</p>}
    <WorkpaperHistory {...{api,ctx,path,onFailure}} label="obligation" head={report} verify={v=>authenticObligation(v,job)} render={event=><ObligationEdition {...{api,ctx,job,onFailure,event}}/>}/>
  </>;
}
export default function WipPerformanceObligations({api,ctx,job,onFailure}){
  const path=obligationPath(job),action=useAmendmentAction({api,ctx,path,onFailure}),[report,setReport]=useState(null);
  async function load(signal){const r=await api.request(path,{signal});if(!await validObligationView(r,job))throw Error('The obligation map and its signed work components could not be verified.');
    if(!signal.aborted)setReport(r);}
  return <section aria-label="Performance obligations"><h4>Performance obligations</h4>
    <button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(load)}>{report?'Refresh performance obligations':'Open performance obligations'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{report&&<Obligations key={(report.sha256??'')+'/'+(report.facts?.sha256??'')} {...{api,ctx,job,report,onFailure}} reload={load}/>}</section>;
}
