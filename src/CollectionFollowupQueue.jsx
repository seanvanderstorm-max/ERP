import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import CollectionFollowupSource,{fetchFollowupSource} from './CollectionFollowupSource.jsx';
import {allowedQueueKinds,followupQueuePath,queueActions,queueKinds,queueStatuses,verifyQueuePage} from './lib/collection-followup-queue.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export default function CollectionFollowupQueue({api,ctx,scope,onFailure,onBack,onJob}){
  const action=useAmendmentAction({api,ctx,path:followupQueuePath,onFailure}),kinds=allowedQueueKinds(ctx);
  const [filters,setFilters]=useState(()=>({branchId:ctx.branchIds[0]?.toLowerCase()??'',asOfDate:promiseDay(),status:'due_or_overdue',kind:'all',owner:''}));
  const [weekly,setWeekly]=useState(null);
  const [limit,setLimit]=useState(25),[view,setView]=useState(null),[trail,setTrail]=useState([null]),[source,setSource]=useState(null);
  function set(key,v){setFilters(f=>({...f,[key]:v}));}
  async function load(signal,f,size,cursors){
    const q=new URLSearchParams({...f,limit:String(size)}),after=cursors.at(-1);if(!f.owner)q.delete('owner');if(after)q.set('after',after);
    const data=await api.request(followupQueuePath+'?'+q,{signal});
    if(!verifyQueuePage(data,f,size,after,ctx))throw Error('The follow-up queue could not be verified for this branch and date.');
    if(!signal.aborted){setView({data,filters:f,limit:size});setTrail(cursors);}
  }
  useEffect(()=>{if(kinds.length)action.run(s=>load(s,filters,25,[null]));},[]);
  async function open(signal,row){const result=await fetchFollowupSource(api,ctx,row,view.filters.branchId,signal);if(!signal.aborted)setSource(result);}
  function changePage(pages){action.run(s=>load(s,view.filters,view.limit,pages));}
  if(!kinds.length)return <p>No collection source types are available in this workspace.</p>;
  if(source)return <CollectionFollowupSource {...{api,ctx,onFailure,source,onJob}} reload={s=>open(s,source.row)} onBack={()=>{setSource(null);action.run(s=>load(s,view.filters,view.limit,trail));}}/>;
  return <section className="card padded" aria-label="Collection follow-up queue"><div className="section-head"><h2>Collection follow-up queue</h2>
    <button type="button" className="button secondary" onClick={onBack}>Back to jobs</button></div>
    {kinds.includes('promise')&&<button type="button" className="button secondary" disabled={action.locked} onClick={()=>{
      const f={...filters,owner:filters.owner.trim(),kind:'promise',status:'overdue'};setFilters(f);action.run(s=>load(s,f,limit,[null]));
    }}>Find overdue payment promises</button>}
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>load(s,{...filters,owner:filters.owner.trim()},limit,[null]));}}>
      <fieldset disabled={action.locked}><legend>Current open actions</legend>
        <label>Collection queue branch<select aria-label="Collection queue branch" value={filters.branchId} required onChange={e=>set('branchId',e.target.value)}>
          {ctx.branchIds.map(id=><option key={id} value={id.toLowerCase()}>{scope.branches.find(b=>b.id.toLowerCase()===id.toLowerCase())?.name??id}</option>)}</select></label>
        <label>Queue comparison date<input type="date" required value={filters.asOfDate} onChange={e=>set('asOfDate',e.target.value)}/></label>
        <label>Collection due status<select aria-label="Collection due status" value={filters.status} onChange={e=>set('status',e.target.value)}>
          {Object.entries(queueStatuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>Collection source type<select aria-label="Collection source type" value={filters.kind} onChange={e=>set('kind',e.target.value)}><option value="all">All permitted sources</option>
          {kinds.map(k=><option key={k} value={k}>{queueKinds[k]}</option>)}</select></label>
        <label>Collection owner filter<input type="search" maxLength={200} value={filters.owner} onChange={e=>set('owner',e.target.value)}/></label>
        <label>Follow-ups per page<select aria-label="Follow-ups per page" value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[1,10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
      </fieldset><button className="button primary" disabled={action.locked}>Find collection follow-ups</button></form>
    {kinds.includes('promise')&&<button className="button secondary" disabled={action.locked} onClick={()=>action.run(async signal=>{
      setWeekly(null);const q=new URLSearchParams({branchId:filters.branchId,end:filters.asOfDate}),r=await api.request('/v1/collections/weekly-review?'+q,{signal});
      if(r.branchId!==filters.branchId||r.end!==filters.asOfDate||BigInt(r.openingCents)+BigInt(r.addedCents)+BigInt(r.adjustedCents)-BigInt(r.settledCents)!==BigInt(r.closingCents))throw Error('The weekly collection totals could not be reconciled.');
      if(!signal.aborted)setWeekly(r);
    })}>Review collection week</button>}
    {weekly&&weekly.branchId===filters.branchId&&weekly.end===filters.asOfDate&&<section aria-label="Weekly collection activity"><h3>Weekly collection activity</h3>
      <p>{weekly.start} through {weekly.end} · Texas business dates recorded in RoofUs</p>
      <p>Opening promises {signedDollars(weekly.openingCents)} · New {signedDollars(weekly.addedCents)} · Adjustments {signedDollars(weekly.adjustedCents)} · Net matched receipts {signedDollars(weekly.settledCents)}</p>
      <p>Closing promises {signedDollars(weekly.closingCents)} · {weekly.openPromises} open</p><p>Disputes · {weekly.openedDisputes} opened or reopened · {weekly.closedDisputes} closed · {weekly.openDisputes} still open</p></section>}
    {action.busy&&<p role="status">Opening collection records…</p>}{action.error&&<p role="alert">{action.error}</p>}
    {view&&<><p>Page {trail.length} · {scope.branches.find(b=>b.id.toLowerCase()===view.filters.branchId)?.name??view.filters.branchId} · {view.filters.asOfDate} · {queueStatuses[view.filters.status]}
      {view.filters.owner&&<> · Owner containing {view.filters.owner}</>}</p>
      {!view.data.items.length&&<p>No open actions match these filters on this page.</p>}
      {view.data.items.map(row=><article key={[row.kind,row.recordId,row.actionKind,row.actionId].join('/')} aria-label={'Collection follow-up '+row.title}><h3>{row.title}</h3>
        <p>{row.jobNumber} · {row.jobName} · {queueActions[row.actionKind]}</p><p>Due {row.dueDate} · {row.status==='overdue'?row.daysOverdue+' days overdue':queueStatuses[row.status]}</p>
        <p>Owner {row.ownerName??'Unassigned'}{row.amountCents!==null&&<> · {signedDollars(row.amountCents)}</>}</p>{row.kind==='promise'&&row.matchedCents!==undefined&&<p>{row.matchedCents==='0'?'Awaiting first payment':'Partially settled'} · {signedDollars(row.matchedCents)} applied of {signedDollars(row.promisedCents)} promised · {signedDollars(row.amountCents)} remaining</p>}{row.sourceReference&&<p>Source {row.sourceReference}</p>}
        <button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(s=>open(s,row))}>{row.actionKind==='promise_due'?'Open installment balance':'Open follow-up source'}</button></article>)}
      {(view.data.nextCursor||trail.length>1)&&<nav aria-label="Collection follow-up pages"><button type="button" className="text-button" disabled={action.locked||trail.length===1} onClick={()=>changePage(trail.slice(0,-1))}>Previous follow-up page</button>
        <button type="button" className="text-button" disabled={action.locked||!view.data.nextCursor} onClick={()=>changePage([...trail,view.data.nextCursor])}>Next follow-up page</button></nav>}</>}
  </section>;
}
