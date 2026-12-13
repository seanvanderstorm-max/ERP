import React,{useEffect,useRef,useState} from 'react';
import SubmissionCorrespondence from './SubmissionCorrespondence.jsx';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {requestQueuePath,verifyRequestPage} from './lib/carrier-request-queue.mjs';

function QueueResults({api,ctx,onFailure,filters,limit}){
  const [page,setPage]=useState(null),[cursors,setCursors]=useState([null]),[refresh,setRefresh]=useState(0);
  const [selected,setSelected]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const cursor=cursors.at(-1),failure=useRef(onFailure);failure.current=onFailure;
  useEffect(()=>{
    const ctrl=new AbortController();
    async function read(){
      try{
        const resp=await api.request(requestQueuePath(filters,cursor,limit),{signal:ctrl.signal});
        const next=verifyRequestPage(resp,filters,ctx.branchIds,limit,cursor);
        if(!ctrl.signal.aborted)setPage(next);
      }catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)failure.current?.(e);}}
    }
    read();return()=>ctrl.abort();
  },[api,ctx.branchIds,filters,limit,cursor,refresh]);
  function changePage(next){
    setPage(null);setSelected(null);setError('');setNotice('');setCursors(next);
  }
  function reload(message=''){
    changePage([null]);setNotice(message);setRefresh(n=>n+1);
  }
  return <>
    <div className="protected-actions"><button className="button secondary" onClick={()=>reload()}>Refresh carrier requests</button></div>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}{!page&&!error&&<p role="status">Loading unanswered requests…</p>}
    {page&&<>
      <p role="status">Page {cursors.length} · {page.items.length} {page.items.length===1?'request':'requests'}</p>
      {page.items.length?<div className="protected-records">{page.items.map(r=><article key={r.id} aria-label={'Request '+r.sourceReference}>
        <div><h3>{r.sourceReference}</h3><p>{r.note}</p>
          <p>{r.dueDate?'Due '+r.dueDate:'No due date'} · Received {r.observedDate}</p>
          <p>{r.job.number} · {r.job.name}{r.job.state==='archived'?' · Archived job':''}</p>
          <p>{r.claim.carrier} · Claim {r.claim.claimReference}</p>
          <p>{r.supplement.title}{r.supplement.reference?' · '+r.supplement.reference:''}</p>
          <p>Submission {r.submission.submissionReference} · Edition {r.submission.editionRevision} · {r.submission.status==='active'?'Active':'Withdrawn'}</p>
          {selected===r.id&&<SubmissionCorrespondence key={r.sha256} api={api} ctx={ctx} onFailure={onFailure} requestTarget={r}
            submission={{...r.submission,supplementId:r.supplement.id,jobId:r.job.id,claimId:r.claim.id,branchId:r.job.branchId}}
            write={ctx.grants.includes('supplements:write')&&r.job.state!=='archived'}
            onReplyRecorded={e=>reload('Reply recorded for '+e.requestReference+'. The queue has been refreshed.')}/>}
        </div>
        <button className="button secondary" aria-expanded={selected===r.id} onClick={()=>setSelected(selected===r.id?null:r.id)}>
          {selected===r.id?'Close request':'Inspect request'}</button>
      </article>)}</div>:<div className="protected-empty"><h3>No unanswered requests match these filters</h3>
        <p>New carrier information requests appear here when staff record them on a submitted supplement.</p></div>}
      <nav aria-label="Carrier request pages" className="protected-actions">
        <button className="button secondary" disabled={cursors.length===1} onClick={()=>changePage(cursors.slice(0,-1))}>Previous requests</button>
        <button className="button secondary" disabled={!page.nextCursor} onClick={()=>changePage([...cursors,page.nextCursor])}>Next requests</button>
      </nav>
    </>}
  </>;
}
export default function CarrierRequestQueue({api,ctx,onBack,onFailure}){
  const [filters,setFilters]=useState(()=>({status:'active',due:'all',through:submissionCalendarDate(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone)}));
  const [limit,setLimit]=useState(25);
  function update(key,value){setFilters(f=>({...f,[key]:value}));}
  return <section className="card padded" aria-label="Unanswered carrier requests"><div className="section-head"><div><h2>Unanswered carrier requests</h2>
    <p>Review outstanding carrier questions across your accessible jobs, earliest due first.</p></div>
    <button className="button secondary" onClick={onBack}>Back to claims</button></div>
    <div className="protected-actions"><label>Submission status<select value={filters.status} onChange={e=>update('status',e.target.value)}>
      <option value="active">Active submissions</option><option value="withdrawn">Withdrawn submissions</option><option value="all">All submissions</option></select></label>
      <label>Request due date<select value={filters.due} onChange={e=>update('due',e.target.value)}>
        <option value="all">All due dates</option><option value="through">Due through a date</option><option value="undated">No due date</option></select></label>
      {filters.due==='through'&&<label>Due through<input required type="date" value={filters.through} onChange={e=>update('through',e.target.value)}/></label>}
      <label>Requests per page<select value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[5,10,25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
    </div>
    {filters.due==='through'&&!filters.through?<p>Choose the last due date to include.</p>:
      <QueueResults key={JSON.stringify([filters,limit])} {...{api,ctx,onFailure,filters,limit}}/>}
  </section>;
}
