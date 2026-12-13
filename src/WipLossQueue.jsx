import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import WipLossReview from './WipLossReview.jsx';
import {lossQueuePath,validLossQueue,verifiedLossReview} from './lib/wip-loss-review.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export default function WipLossQueue({api,ctx,scope,onFailure,onBack}){
  const [branch,setBranch]=useState(ctx.branchIds[0]?.toLowerCase()??''),[status,setStatus]=useState('open'),[page,setPage]=useState(null),[trail,setTrail]=useState([null]),[source,setSource]=useState(null);
  const path=lossQueuePath(branch),action=useAmendmentAction({api,ctx,path,onFailure});
  async function load(signal,history=[null]){
    const after=history.at(-1),q=new URLSearchParams({status,limit:'25'});if(after)q.set('afterId',after);
    const v=await api.request(path+'?'+q,{signal});if(!validLossQueue(v,branch,status,after))throw Error('The forecast loss queue could not be verified for this branch.');
    if(!signal.aborted){setPage(v);setTrail(history);setSource(null);}
  }
  async function open(signal,row){
    const [job,r]=await Promise.all([api.request('/v1/operating-records/jobs/'+row.jobId,{signal}),api.request(row.apiPath,{signal})]);const item=r?.items?.find(v=>v.lossId===row.lossId);
    if(job?.id!==row.jobId||job.branchId!==branch||!item||!await verifiedLossReview(r,job,row.cutoff)||!same(eventPin(item.review??item.routing),eventPin(row.source))||item.status!==row.status)throw Error('This loss review changed. Refresh the branch queue.');
    if(!signal.aborted)setSource({job,r,row});
  }
  function filter(fn,v){fn(v);setPage(null);setSource(null);setTrail([null]);}
  return <section className="card padded" aria-label="Forecast loss queue"><div className="section-head"><h2>Forecast loss queue</h2><button type="button" className="button secondary" onClick={onBack}>Back to jobs</button></div>
    {source?<><p>{source.row.jobNumber} · {source.row.jobName} · {source.row.cutoff}</p><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>load(s,trail))}>Back to forecast loss queue</button>
      <WipLossReview {...{api,ctx,onFailure}} job={source.job} cutoff={source.row.cutoff} initial={source.r} focusId={source.row.lossId}/></>:
      <><form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>load(s));}}><fieldset disabled={action.locked}><legend>Forecast loss queue filters</legend>
        <label>Loss queue branch<select aria-label="Loss queue branch" required value={branch} onChange={e=>filter(setBranch,e.target.value)}>{ctx.branchIds.map(id=><option key={id} value={id.toLowerCase()}>{scope.branches.find(b=>b.id.toLowerCase()===id.toLowerCase())?.name??id}</option>)}</select></label>
        <label>Loss queue status<select aria-label="Loss queue status" value={status} onChange={e=>filter(setStatus,e.target.value)}><option value="open">Awaiting review</option><option value="reviewed">Reviewed</option><option value="all">All</option></select></label>
        </fieldset><button className="button primary" disabled={action.locked}>Find forecast losses</button></form>
      {page&&<>{!page.items.length&&<p>No forecast losses match this filter on this page.</p>}{page.items.map(row=><article aria-label={'Forecast loss '+row.jobNumber} key={row.lossId}><h3>{row.jobNumber} · {row.jobName}</h3>
        <p>{row.owner} · {row.cutoff} · {signedDollars(row.exposureCents)} · {row.status}{row.dueDate&&' · Due '+row.dueDate}</p><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,row))}>Open loss review</button></article>)}
        {(trail.length>1||page.nextAfterId)&&<nav aria-label="Forecast loss pages"><button type="button" className="text-button" disabled={action.locked||trail.length===1} onClick={()=>action.run(s=>load(s,trail.slice(0,-1)))}>Previous loss page</button>
          <button type="button" className="text-button" disabled={action.locked||!page.nextAfterId} onClick={()=>action.run(s=>load(s,[...trail,page.nextAfterId]))}>Next loss page</button></nav>}</>}</>}
    {action.error&&<p role="alert">{action.error}</p>}</section>;
}
