import React,{useEffect,useState} from 'react';
import {availableExceptionKinds,exceptionAmounts,exceptionKinds,exceptionPath,verifyExceptionPage} from './lib/collection-controller-exceptions.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import ControllerExceptionSource,{fetchControllerException} from './ControllerExceptionSource.jsx';

export default function CollectionControllerExceptions({api,ctx,scope,onBack,onJob,onFailure}){
  const action=useAmendmentAction({api,ctx,path:exceptionPath,onFailure}),kinds=availableExceptionKinds(ctx);
  const [filter,setFilter]=useState({branchId:ctx.branchIds[0]?.toLowerCase()??'',kind:'all'}),[limit,setLimit]=useState(25);
  const [result,setResult]=useState(null),[source,setSource]=useState(null);
  async function load(signal,f,size,trail){
    const q=new URLSearchParams({...f,limit:String(size)}),after=trail.at(-1);if(after)q.set('after',after);
    const data=await api.request(exceptionPath+'?'+q,{signal});
    if(!verifyExceptionPage(data,f,size,after,ctx))throw Error('Refresh the exceptions for the selected branch and type.');
    if(!signal.aborted)setResult({data,f,size,trail});
  }
  useEffect(()=>{if(kinds.length)action.run(s=>load(s,filter,limit,[null]));},[]);
  async function open(signal,row){const target=await fetchControllerException(api,ctx,row,result.f.branchId,signal);if(!signal.aborted)setSource(target);}
  if(source)return <ControllerExceptionSource {...{api,ctx,source,onJob,onFailure}} reload={s=>open(s,source.row)} onBack={()=>{setSource(null);action.run(s=>load(s,result.f,result.size,result.trail));}}/>;
  return <section aria-label="Controller collection exceptions" className="card padded"><div className="section-head"><h2>Controller collection exceptions</h2>
    <button className="button secondary" type="button" onClick={onBack}>Back to jobs</button></div>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>load(s,filter,limit,[null]));}}><fieldset disabled={action.locked}><legend>Current exceptions</legend>
      <label>Controller exception branch<select aria-label="Controller exception branch" required value={filter.branchId} onChange={e=>setFilter({...filter,branchId:e.target.value})}>
        {ctx.branchIds.map(id=><option key={id} value={id.toLowerCase()}>{scope.branches.find(b=>b.id.toLowerCase()===id.toLowerCase())?.name??id}</option>)}</select></label>
      <label>Controller exception type<select aria-label="Controller exception type" value={filter.kind} onChange={e=>setFilter({...filter,kind:e.target.value})}><option value="all">All permitted exceptions</option>
        {kinds.map(k=><option key={k} value={k}>{exceptionKinds[k]}</option>)}</select></label>
      <label>Exceptions per page<select aria-label="Exceptions per page" value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[1,10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
    </fieldset><button className="button primary" disabled={action.locked}>Find collection exceptions</button></form>
    {action.error&&<p role="alert">{action.error}</p>}{action.busy&&<p role="status">Opening collection exceptions…</p>}
    {result&&<><p>Page {result.trail.length} · {scope.branches.find(b=>b.id.toLowerCase()===result.f.branchId)?.name??result.f.branchId}</p>
      {!result.data.items.length&&<p>No current exceptions match these filters on this page.</p>}
      {result.data.items.map(row=><article key={row.kind+'/'+row.actionId} aria-label={'Controller exception '+row.title}><h3>{row.title}</h3>
        <p>{row.jobNumber} · {row.jobName} · {row.sourceDate}</p><p>{exceptionAmounts[row.kind]} {signedDollars(row.amountCents)}</p>
        {row.sourceReference&&<p>Source {row.sourceReference}</p>}<button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,row))}>Open exception source</button></article>)}
      {(result.data.nextCursor||result.trail.length>1)&&<nav aria-label="Controller exception pages">
        <button className="text-button" type="button" disabled={action.locked||result.trail.length===1} onClick={()=>action.run(s=>load(s,result.f,result.size,result.trail.slice(0,-1)))}>Previous exception page</button>
        <button className="text-button" type="button" disabled={action.locked||!result.data.nextCursor} onClick={()=>action.run(s=>load(s,result.f,result.size,[...result.trail,result.data.nextCursor]))}>Next exception page</button></nav>}</>}
  </section>;
}
