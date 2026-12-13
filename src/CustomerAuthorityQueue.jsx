import React,{useEffect,useRef,useState} from 'react';
import {decisionStatusNames} from './lib/amendment-decisions.mjs';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {authorityActions,authorityQueuePath,verifyAuthorityPack,verifyAuthorityPreview,verifyAuthorityQueuePage} from './lib/customer-authority-queue.mjs';

function QueueExport({api,ctx,filters,onFailure}){
  const [preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[api]);
  async function perform(download){
    if(active.current)return;
    const ctrl=new AbortController(),signal=ctrl.signal;active.current=ctrl;setBusy(true);setError('');setMessage('');
    try{
      if(!download){
        setPreview(null);
        const result=await api.request(authorityQueuePath+'/export-preview?'+new URLSearchParams(filters),{signal});
        const reviewed=verifyAuthorityPreview(result,filters);if(!signal.aborted)setPreview(reviewed);
        return;
      }
      const session=await api.request('/auth/session',{signal});
      if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Object.assign(Error('Reopen the queue with your current branch access.'),{status:403});
      const res=await api.request(authorityQueuePath+'/export',{method:'POST',signal,rawResponse:true,timeoutMs:180000,
        headers:{'content-type':'application/json','x-csrf-token':session.csrfToken},body:JSON.stringify({...filters,expectedSha256:preview.sha256})});
      const file=await verifyAuthorityPack(res,preview);
      if(!sameReviewScope(ctx,await api.session({signal})))throw Object.assign(Error('Your workspace access changed. Reopen the queue.'),{status:403});
      if(signal.aborted)return;
      const url=URL.createObjectURL(file.blob),link=document.createElement('a');
      try{link.href=url;link.download='roofus-customer-authority-'+file.exportId+'.json';document.body.appendChild(link);link.click();}
      finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
      setMessage('Reviewed authority export downloaded.');
    }catch(e){
      if(signal.aborted)return;
      if(e.status===409){setPreview(null);setError('The filtered queue changed. Preview the export again.');}
      else setError(e.message);
      if(e.status===401||e.status===403){setPreview(null);onFailure?.(e);}
    }finally{if(active.current===ctrl){active.current=null;if(!signal.aborted)setBusy(false);}}
  }
  return <section aria-label="Authority queue export"><h3>Filtered review pack</h3>
    <button type="button" className="button secondary" disabled={busy} onClick={()=>perform(false)}>Preview filtered authority export</button>
    {preview&&<><p>{preview.count} {preview.count===1?'amendment':'amendments'} in the reviewed export · all matching pages</p>
      <p>Snapshot SHA-256 <code>{preview.sha256}</code></p>
      <button type="button" className="button primary" disabled={busy} onClick={()=>perform(true)}>Download reviewed authority export</button></>}
    {busy&&<p role="status">Verifying the review pack…</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}

function QueueResults({api,ctx,filters,limit,onOpen,onFailure}){
  const [cursors,setCursors]=useState([null]),[page,setPage]=useState(null),[error,setError]=useState(''),[version,setVersion]=useState(0);
  const [opening,setOpening]=useState(false);
  const cursor=cursors.at(-1),callback=useRef(onFailure),navigation=useRef(null);callback.current=onFailure;
  useEffect(()=>()=>navigation.current?.abort(),[]);
  useEffect(()=>{
    const ctrl=new AbortController();
    const params=new URLSearchParams({...filters,limit:String(limit)});if(cursor)params.set('afterId',cursor);
    async function read(){
      try{const result=await api.request(authorityQueuePath+'?'+params,{signal:ctrl.signal});
        const current=verifyAuthorityQueuePage(result,filters,limit,cursor);if(!ctrl.signal.aborted)setPage(current);
      }catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)callback.current?.(e);}}
    }
    read();return()=>ctrl.abort();
  },[api,filters,limit,cursor,version]);
  function change(next){setError('');setPage(null);setCursors(next);}
  async function open(r){
    if(navigation.current)return;
    const ctrl=new AbortController();navigation.current=ctrl;
    setOpening(true);setError('');
    try{await onOpen(r,ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)callback.current?.(e);}}
    finally{if(navigation.current===ctrl){navigation.current=null;if(!ctrl.signal.aborted)setOpening(false);}}
  }
  return <>
    <button type="button" className="text-button" onClick={()=>{change([null]);setVersion(n=>n+1);}}>Refresh authority queue</button>
    {error&&<p role="alert">{error}</p>}
    {!page&&!error&&<p role="status">Loading customer amendments…</p>}
    {page&&<><p role="status">Page {cursors.length} · {page.items.length} {page.items.length===1?'amendment':'amendments'}</p>
      {page.items.length===0&&<p>No customer amendments match these filters.</p>}
      {page.items.map(r=><article key={r.amendmentId} aria-label={'Authority queue item '+r.title}><h3>{r.title}</h3>
        <p>{r.jobNumber} · {r.jobName}{r.jobState==='archived'?' · Archived job':''} · {r.customerName} · Claim {r.claimReference}</p>
        <p>{r.status==='open'?'Open':'Closed'} · {decisionStatusNames[r.decisionStatus]}</p>
        <p><strong>Next action</strong> · {authorityActions[r.nextAction]}</p>
        {r.preparationAction&&r.preparationAction!==r.nextAction&&<p>Preparation · {authorityActions[r.preparationAction]}</p>}
        <p>Proposed change {r.proposedNetCents===null?'not priced':signedDollars(r.proposedNetCents)}
          {' · '}Effective customer authority {r.effectiveAuthority?signedDollars(r.effectiveAuthority.netChangeCents):'not recorded'}</p>
        <details><summary>Retained sources</summary><p>Amendment revision {r.amendment.revision} · <code>{r.amendment.sha256}</code></p>
          <p>Supplement edition {r.supplementEdition.revision} · <code>{r.supplementEdition.sha256}</code></p>
          {r.customerEdition&&<p>Customer edition {r.customerEdition.revision} · Actual copy SHA-256 <code>{r.customerEdition.contentSha256}</code></p>}
          {r.presentation&&<p>Presentation {r.presentation.revision} · {r.presentation.recipientName} · {r.presentation.presentedDate}</p>}
          {r.decision&&<p>Customer decision {r.decision.revision} · <code>{r.decision.sha256}</code></p>}
          {r.pendingInstrument&&<p>Instrument awaiting verification · {r.pendingInstrument.reason}</p>}</details>
        <button type="button" disabled={opening} className="button secondary" onClick={()=>open(r)}>Open queued amendment {r.title}</button>
      </article>)}
      <nav aria-label="Customer authority pages" className="protected-actions">
        <button type="button" disabled={cursors.length===1} className="button secondary" onClick={()=>change(cursors.slice(0,-1))}>Previous authority page</button>
        <button type="button" disabled={!page.nextAfterId} className="button secondary" onClick={()=>change([...cursors,page.nextAfterId])}>Next authority page</button>
      </nav>
      {page.canExport&&ctx.grants.includes('contracts:export')&&<QueueExport {...{api,ctx,filters,onFailure}}/>}</>}
  </>;
}

export default function CustomerAuthorityQueue({api,ctx,onFailure,onOpen,onBack}){
  const [filters,setFilters]=useState(()=>({branchId:ctx.branchIds[0]?.toLowerCase()??'',status:'open',search:''}));
  const [limit,setLimit]=useState(25),[search,setSearch]=useState(''),[branchNames,setBranchNames]=useState({});
  useEffect(()=>{
    let alive=true;
    api.scope().then(result=>{
      if(alive&&Array.isArray(result?.branches))setBranchNames(Object.fromEntries(result.branches.filter(b=>b?.id&&typeof b.name==='string').map(b=>[b.id.toLowerCase(),b.name])));
    }).catch(()=>{});
    return()=>{alive=false;};
  },[api]);
  useEffect(()=>{
    const timer=setTimeout(()=>setFilters(f=>f.search===search.trim()?f:{...f,search:search.trim()}),200);
    return()=>clearTimeout(timer);
  },[search]);
  return <section className="card padded" aria-label="Customer authority queue">
    <div className="section-head"><h2>Customer authority queue</h2><button type="button" className="button secondary" onClick={onBack}>Back to claims</button></div>
    <div className="protected-actions">
      <label>Branch<select aria-label="Authority queue branch" value={filters.branchId} onChange={e=>setFilters({...filters,branchId:e.target.value})}>
        {ctx.branchIds.map(id=><option key={id} value={id.toLowerCase()}>{branchNames[id.toLowerCase()]??id}</option>)}</select></label>
      <label>Status<select aria-label="Authority queue status" value={filters.status} onChange={e=>setFilters({...filters,status:e.target.value})}>
        <option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option></select></label>
      <label>Search customer authority<input type="search" aria-label="Search customer authority" maxLength={200} placeholder="Job, claim, customer or amendment" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label>Authority items per page<select aria-label="Authority items per page" value={limit} onChange={e=>setLimit(Number(e.target.value))}>
        {[1,5,10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
    </div>
    {!filters.branchId?<p>No branches are available in this workspace.</p>:filters.search!==search.trim()?<p role="status">Updating the search…</p>:
      <QueueResults key={JSON.stringify([filters,limit])} {...{api,ctx,filters,limit,onFailure,onOpen}}/>}
  </section>;
}
