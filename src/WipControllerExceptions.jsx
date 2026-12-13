import React,{useState} from 'react';
import {SignedEvidenceSource} from './AmendmentBase.jsx';
import WipCutoffClose,{CutoffCloseEdition} from './WipCutoffClose.jsx';
import WipCompletionCeiling,{CeilingEdition} from './WipCompletionCeiling.jsx';
import WipWorkpaperForecast,{ForecastFacts} from './WipWorkpaperForecast.jsx';
import WipForecastCostBasis from './WipForecastCostBasis.jsx';
import WipLossReview,{LossBasis} from './WipLossReview.jsx';
import WipReconcilingItems,{ItemForm,ReconcilingItemEdition} from './WipReconcilingItems.jsx';
import {ControlEdition} from './WipExternalControlComparison.jsx';
import {eventPin,same} from './lib/collection-applications.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {itemsPath,validItemEvent,validItemSummary} from './lib/wip-reconciling-items.mjs';
import {exceptionEvidenceType,exceptionNames,validExceptionPage,verifyExceptionSource,workpaperQueuePath} from './lib/wip-controller-exceptions.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
async function readCurrentItem(api,job,id,signal){
  const view=await api.request(itemsPath(job)+'/'+id,{signal});
  if(!validItemSummary(view.item,job)||view.item.itemId!==id||!await validItemEvent(view.latest,job)||!same(eventPin(view.latest),eventPin(view.item.event))||
    typeof view.canAssign!=='boolean'||typeof view.canResolve!=='boolean')throw Error('The current item and its available decisions could not be verified.');
  return view;
}
function ItemDecision({api,ctx,job,onFailure,initial}){
  const [view,setView]=useState(initial),[form,setForm]=useState('');
  async function reload(signal){const d=await readCurrentItem(api,job,view.item.itemId,signal);if(!signal.aborted)setView(d);}
  return <section aria-label="Current reconciling item"><p>{view.item.status==='resolved'?'Resolved':'Open'} · {view.item.owner} · Due {view.item.dueDate}</p>
    {view.item.disposition&&<p>{view.item.disposition.reason}</p>}{!form&&view.canAssign&&<button type="button" className="text-button" onClick={()=>setForm('assign')}>Reassign reconciling item</button>}
    {!form&&view.canResolve&&<button type="button" className="text-button" onClick={()=>setForm('resolve')}>Resolve reconciling item</button>}
    {form&&<ItemForm key={view.latest.sha256+form} {...{api,ctx,job,onFailure,view,reload}} mode={form} close={()=>setForm('')}/>}</section>;
}
function ExceptionDetail({api,ctx,onFailure,selected:{job,e,row,current}}){
  const cutoff=row.originCutoff,props={api,ctx,job,cutoff,onFailure},type=exceptionEvidenceType(row,job);
  const Source={item:ReconcilingItemEdition,control:ControlEdition,close:CutoffCloseEdition,forecast:ForecastFacts,ceiling:CeilingEdition}[type];
  return <><h3>{exceptionNames[row.kind]} · {job.number} · {job.name}</h3><p>{row.decision}</p><p>{row.owner??'Unassigned'} · {row.status==='resolved'?'Resolved':'Open'} · Original cutoff {cutoff}{row.dueDate&&' · Due '+row.dueDate}</p>
    <section aria-label="Exception source edition"><h4>Exception source edition {e.revision}</h4>
      {Source?<Source {...props} event={e}/>:<><p>{e.owner} · {e.actor} · {e.reviewDate??e.routedDate}</p><p>{e.reason}</p>
        <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.evidence} downloadLabel="Download loss review evidence"/>
        <LossBasis {...props} point={e.position} exposure={e.exposureCents}/></>}<p>Exception source SHA-256 <code>{e.sha256}</code></p></section>
    <section aria-label="Workpaper exception action"><h4>Current workpaper action</h4>
      {row.kind==='reconciling_item'&&<ItemDecision {...props} initial={current}/>}
      {row.kind==='control_difference'&&<WipReconcilingItems {...props}/>}
      {row.kind==='forecast_loss'&&<WipLossReview {...props} focusId={type==='loss'?e.lossId:null}/>}
      {row.kind==='cost_basis'&&<><WipForecastCostBasis {...props} forecast={e}/><WipWorkpaperForecast {...props}/></>}
      {row.kind==='completion_ceiling'&&<WipCompletionCeiling {...props}/>}
      {row.kind==='cutoff_close'&&<WipCutoffClose {...props}/>}</section></>;
}
export default function WipControllerExceptions({api,ctx,scope,onFailure,onBack}){
  const [f,setF]=useState(()=>({branch:ctx.branchIds[0]?.toLowerCase()??'',cutoff:promiseDay(),kind:'all',owner:'',unassigned:false,status:'open'}));
  const [page,setPage]=useState(null),[trail,setTrail]=useState([null]),[selected,setSelected]=useState(null);
  const path=workpaperQueuePath(f.branch),op=useAmendmentAction({api,ctx,path,onFailure});
  function set(k,v){setF(p=>({...p,[k]:v,...(k==='unassigned'&&v?{owner:''}:{})}));setPage(null);setTrail([null]);setSelected(null);}
  async function load(signal,cursors=[null]){
    const q=new URLSearchParams({cutoff:f.cutoff,status:f.status,kind:f.kind,limit:'25'});if(f.owner.trim())q.set('owner',f.owner.trim());if(f.unassigned)q.set('unassigned','true');
    if(cursors.at(-1))q.set('afterKey',cursors.at(-1));
    const v=await api.request(path+'?'+q,{signal});if(!validExceptionPage(v,f))throw Error('The controller exceptions could not be verified for this branch and cutoff.');
    if(!signal.aborted){setPage(v);setTrail(cursors);setSelected(null);}
  }
  async function open(signal,row){
    const [job,original]=await Promise.all([api.request('/v1/operating-records/jobs/'+row.jobId,{signal}),api.request(row.source.apiPath,{signal})]);
    if(job.id!==row.jobId||job.branchId!==f.branch||!await verifyExceptionSource(row,job,original))throw Error('The workpaper exception differs from the selected source. Refresh the queue.');
    const current=row.kind==='reconciling_item'?await readCurrentItem(api,job,original.event.itemId,signal):null;
    if(!signal.aborted)setSelected({job,e:original.event,row,current});
  }
  return <section className="card padded" aria-label="Controller workpaper exceptions"><div className="section-head"><h2>Controller workpaper exceptions</h2><button type="button" className="button secondary" onClick={onBack}>Back to jobs</button></div>
    {selected?<><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>load(s,trail))}>Back to workpaper exceptions</button><ExceptionDetail {...{api,ctx,onFailure,selected}}/></>:
      <><form className="protected-form" onSubmit={e=>{e.preventDefault();op.run(s=>load(s));}}><fieldset disabled={op.locked}><legend>Workpaper exception filters</legend>
        <label>Workpaper exception branch<select required aria-label="Workpaper exception branch" value={f.branch} onChange={e=>set('branch',e.target.value)}>{ctx.branchIds.map(id=><option key={id} value={id.toLowerCase()}>{scope.branches.find(b=>b.id.toLowerCase()===id.toLowerCase())?.name??id}</option>)}</select></label>
        <label>Workpaper exception cutoff<input type="date" required max={promiseDay()} value={f.cutoff} onChange={e=>set('cutoff',e.target.value)}/></label>
        <label>Workpaper exception owner<input maxLength={160} disabled={f.unassigned} value={f.owner} onChange={e=>set('owner',e.target.value)}/></label>
        <label><input type="checkbox" checked={f.unassigned} onChange={e=>set('unassigned',e.target.checked)}/>Unassigned only</label>
        <label>Workpaper exception status<select aria-label="Workpaper exception status" value={f.status} onChange={e=>set('status',e.target.value)}><option value="open">Open</option><option value="resolved">Resolved</option><option value="all">All statuses</option></select></label>
        <label>Workpaper exception kind<select aria-label="Workpaper exception kind" value={f.kind} onChange={e=>set('kind',e.target.value)}><option value="all">All kinds</option>{Object.entries(exceptionNames).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label></fieldset>
        <button className="button primary" disabled={op.locked}>Find workpaper exceptions</button></form>
        {page&&<>{!page.items.length&&<p>No workpaper exceptions match these filters on this page.</p>}{page.items.map(row=><article key={row.key} aria-label={exceptionNames[row.kind]+' · '+row.jobNumber}><h3>{row.jobNumber} · {row.jobName}</h3>
          <p>{exceptionNames[row.kind]} · {row.status==='resolved'?'Resolved':'Open'} · {row.owner??'Unassigned'}{row.dueDate&&' · Due '+row.dueDate}</p><p>{row.decision}</p>
          <p>Original cutoff {row.originCutoff}{row.amountCents!==null&&' · '+signedDollars(row.amountCents)}</p><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,row))}>Open workpaper exception</button></article>)}
          {(page.nextAfterKey||trail.length>1)&&<nav aria-label="Workpaper exception pages"><button type="button" className="text-button" disabled={op.locked||trail.length<2} onClick={()=>op.run(s=>load(s,trail.slice(0,-1)))}>Previous exceptions page</button>
            <button type="button" className="text-button" disabled={op.locked||!page.nextAfterKey} onClick={()=>op.run(s=>load(s,[...trail,page.nextAfterKey]))}>Next exceptions page</button></nav>}</>}</>}
    {op.error&&<p role="alert">{op.error}</p>}</section>;
}
