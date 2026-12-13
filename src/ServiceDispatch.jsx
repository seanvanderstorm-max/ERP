import React,{useEffect,useRef,useState} from 'react';
import {TicketWorkspace} from './ServiceTickets.jsx';
import DispatchMetrics from './DispatchMetrics.jsx';
import {checkedDispatchPage,confirmDispatchScope,dispatchFilters,loadDispatchPage,dueSources,visitSources} from './lib/service-dispatch.mjs';

const choices={
  status:[['open','Open'],['closed','Closed'],['all','All statuses']],
  priority:[['all','All priorities'],['urgent','Urgent'],['routine','Routine']],
  hold:[['all','All tickets'],['held','On weather hold'],['clear','Clear']],
  due:[['all','All due dates'],['overdue','Overdue'],['today','Due on selected date'],['upcoming','After selected date'],['undated','Open with no due date']]
};
const filterLabels={status:'Dispatch status',priority:'Dispatch priority',hold:'Weather hold',due:'Follow-up due'};

function QueueFilters({filters,limit,updateFilter,updateLimit}){
  return <div className="protected-actions">{Object.entries(choices).map(([name,items])=><label key={name}>{filterLabels[name]}
    <select aria-label={filterLabels[name]} value={filters[name]} onChange={e=>updateFilter(name,e.target.value)}>
      {items.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>)}
    <label>Compare due dates to<input type="date" required value={filters.asOf} onChange={e=>updateFilter('asOf',e.target.value)}/></label>
    <label>Tickets per page<select aria-label="Tickets per page" value={limit} onChange={e=>updateLimit(Number(e.target.value))}>
      {[10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
  </div>;
}
function DispatchRow({row,open,busy}){
  return <article><div><strong>{row.subject}</strong><p>{row.jobNumber} · {row.jobName} · Ticket #{row.ticketNumber}</p>
    <p>{row.effectivePriority==='urgent'?'Urgent':'Routine'} · {row.status==='open'?'Open':'Closed'}{row.onHold?' · Weather hold':''} · {row.assignee??'Unassigned'}</p>
    {row.dueOn?<p>{dueSources[row.dueSource]??'Follow-up'} · {row.dueOn}</p>:row.status==='open'&&<p>No follow-up date</p>}
    {row.visitOn&&<p>{visitSources[row.visitSource]??'Service visit'} · {row.visitOn}{row.visitWindow?' · '+row.visitWindow:''}</p>}
    {row.maintenanceOn&&<p>Maintenance · {row.maintenanceOn}</p>}
    </div><button className="button secondary" type="button" disabled={busy} onClick={()=>open(row)}>Open service ticket</button></article>;
}
export default function ServiceDispatch({api,ctx,onFailure,onBack}){
  const [filters,setFilters]=useState(dispatchFilters),[limit,setLimit]=useState(25),[cursors,setCursors]=useState([null]);
  const [version,setVersion]=useState(0),[page,setPage]=useState(null),[error,setError]=useState(''),[target,setTarget]=useState(null),[opening,setOpening]=useState(false);
  const [metricsVersion,setMetricsVersion]=useState(0);
  const [searchDraft,setSearchDraft]=useState(''),[search,setSearch]=useState('');
  const activeOpen=useRef(null),cursor=cursors.at(-1);
  function report(e){setError(e.message);if(e.status===401||e.status===403)onFailure(e);}
  useEffect(()=>{
    setPage(null);setError('');setOpening(false);
    if(!filters.asOf||target)return;
    const ctrl=new AbortController();
    async function load(){
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const result=checkedDispatchPage(await loadDispatchPage(api,filters,cursor,limit,search,ctrl.signal),filters,cursor,limit,ctx);
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(!ctrl.signal.aborted)setPage(result);
    }
    load().catch(e=>{if(!ctrl.signal.aborted)report(e);});
    return()=>{ctrl.abort();activeOpen.current?.abort();activeOpen.current=null;};
  },[api,ctx,cursor,filters,limit,version,target,onFailure,search]);
  function reset(){setPage(null);setCursors([null]);setVersion(v=>v+1);}
  function updateFilter(name,value){reset();setFilters(f=>({...f,[name]:value}));}
  function drilldown(next){reset();setSearch('');setSearchDraft('');setFilters({...next});}
  function applySearch(term){reset();setSearch(term.trim());setSearchDraft(term.trim());}
  function refresh(){reset();setMetricsVersion(v=>v+1);}
  async function open(row){
    activeOpen.current?.abort();
    const ctrl=new AbortController();activeOpen.current=ctrl;setOpening(true);setError('');
    try{
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const job=await api.workspaceSearchRecord('jobs',row.jobId);
      if(!job||job.id!==row.jobId||job.branchId!==row.branchId||job.state==='archived'||!ctx.branchIds.includes(job.branchId))
        throw Error('This job changed. Refresh the dispatch queue.');
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(!ctrl.signal.aborted)setTarget({job,ticketId:row.ticketId});
    }catch(e){if(!ctrl.signal.aborted)report(e);}
    finally{if(!ctrl.signal.aborted)setOpening(false);}
  }
  function backToDispatch(){setTarget(null);setError('');}
  if(target)return <section className="card padded" aria-label="Dispatch ticket">
    <button className="text-button" onClick={backToDispatch}>Back to dispatch</button>
    <h2>{target.job.number} · {target.job.name}</h2>
    <TicketWorkspace key={target.ticketId} job={target.job} initialTicketId={target.ticketId} {...{api,ctx,onFailure}}
      onBackToDispatch={backToDispatch} onRefreshJob={backToDispatch}/>
  </section>;
  return <section className="card padded" aria-label="Service dispatch"><div className="section-head"><h2>Service dispatch</h2>
    <button type="button" className="button secondary" onClick={onBack}>Back to jobs</button></div>
    <form className="protected-actions" role="search" aria-label="Find a service ticket" onSubmit={e=>{e.preventDefault();applySearch(searchDraft);}}>
      <label>Find a service ticket<input type="search" value={searchDraft} maxLength={120}
        placeholder="Job name, job number, subject or #ticket" onChange={e=>setSearchDraft(e.target.value)}/></label>
      <button className="button secondary" type="submit">Search tickets</button>
      {(search||searchDraft)&&<button className="text-button" type="button" onClick={()=>applySearch('')}>Clear search</button>}
    </form>
    <QueueFilters {...{filters,limit,updateFilter}} updateLimit={n=>{reset();setLimit(n);}}/>
    <button type="button" className="button secondary" onClick={refresh}>Refresh dispatch</button>
    {filters.asOf&&<DispatchMetrics key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,filters.asOf,metricsVersion])}
      {...{api,ctx,filters,onFailure}} searchActive={Boolean(search)} onDrilldown={drilldown}/>}
    {error&&<p role="alert">{error}</p>}
    {!filters.asOf?<p>Choose a date to review the dispatch queue.</p>:!page&&!error?<p role="status">Loading service dispatch…</p>:null}
    {page&&<>{page.items.length?<div className="protected-records">{page.items.map(row=><DispatchRow key={row.ticketId} row={row} open={open} busy={opening}/>)}</div>:<p>No service tickets match these filters.</p>}
      <nav className="protected-actions" aria-label="Dispatch pages">
        <button type="button" className="button secondary" disabled={cursors.length===1} onClick={()=>{setPage(null);setCursors(cursors.slice(0,-1));}}>Previous dispatch page</button>
        <button type="button" className="button secondary" disabled={!page.nextCursor} onClick={()=>{setPage(null);setCursors([...cursors,page.nextCursor]);}}>Next dispatch page</button>
      </nav></>}
  </section>;
}
