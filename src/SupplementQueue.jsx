import React,{useEffect,useRef,useState} from 'react';
import {centsToDollars} from './lib/supplement-format.mjs';

const statuses={draft:'Draft',prepared:'Prepared',submitted:'Reported submitted',response_received:'Reported response received',closed:'Reported closed'};
const uuid=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/i.test(x);
const amount=x=>typeof x==='string'&&/^(0|[1-9]\d{0,14})$/.test(x);
const valid=(r,ctx)=>r&&uuid(r.id)&&uuid(r.claimId)&&uuid(r.jobId)&&uuid(r.branchId)&&ctx.branchIds.some(b=>typeof b==='string'&&b.toLowerCase()===r.branchId.toLowerCase())&&r.job?.id===r.jobId&&r.claim?.id===r.claimId&&typeof r.job?.name==='string'&&typeof r.job?.number==='string'&&typeof r.job?.state==='string'&&typeof r.claim?.carrier==='string'&&typeof r.claim?.claimReference==='string'&&typeof r.data?.title==='string'&&Object.hasOwn(statuses,r.data.status)&&typeof r.data.observedDate==='string'&&amount(r.data.requestedCents)&&(r.data.responseCents===null||amount(r.data.responseCents))&&typeof r.sourceStale==='boolean';
const money=x=>'$'+centsToDollars(x);

export default function SupplementQueue({api,ctx,onFailure,onBack,onOpen}){
 const [items,setItems]=useState([]),[cursor,setCursor]=useState(null),[loading,setLoading]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
 const generation=useRef(0),live=useRef(true);
 useEffect(()=>()=>{live.current=false;generation.current++;},[]);
 async function fetchPage(next=null){
  const token=++generation.current;setLoading(true);setError('');
  if(!next){setItems([]);setCursor(null);setLoaded(false);}
  try{
   const page=await api.supplementQueue(next);
   if(!Array.isArray(page?.items)||page.items.length>25||page.items.some(r=>!valid(r,ctx))||!(page.nextCursor===null||uuid(page.nextCursor))||page.nextCursor!==null&&(!page.items.length||page.nextCursor!==page.items.at(-1).id)||page.items.some((r,i)=>i&&r.id<=page.items[i-1].id)||next&&page.items.some(r=>r.id<=next))throw Error('The supplement queue could not be verified.');
   if(live.current&&token===generation.current){setItems(previous=>next?[...previous,...page.items]:page.items);setCursor(page.nextCursor);setLoaded(true);}
  }catch(e){if(live.current&&token===generation.current){setItems([]);setCursor(null);setLoaded(false);setError(e.message);onFailure(e);}}
  finally{if(live.current&&token===generation.current)setLoading(false);}
 }
 useEffect(()=>{void fetchPage();},[]);
 return <section className="card padded"><div className="section-head"><div><h2>Supplement follow-up</h2><p>Review manually recorded supplement observations across accessible jobs.</p></div><button className="button secondary" onClick={onBack}>Back to claims</button></div>
  <div className="protected-notice" role="status">Statuses and amounts are staff observations. This list does not confirm insurer receipt or approval, send anything, or post to accounting.</div>
  {error&&<div className="protected-notice is-error" role="alert">{error}</div>}
  <div className="protected-actions"><button className="button secondary" disabled={loading} onClick={()=>fetchPage()}>Refresh supplement follow-up</button></div>
  {loading&&!loaded&&<p>Loading supplements…</p>}
  {loaded&&<><p>{cursor?'More supplements are available. Load more to continue.':'No more results in this pass.'} This live view is ordered by record ID; refresh to see new records that sort before the current position.</p>{items.length?<div className="protected-records">{items.map(r=><article key={r.id}><div><strong>{r.data.title}</strong><p>Job: {r.job.number} · {r.job.name} {r.job.state==='archived'?'(archived)':''}</p><p>Claim: {r.claim.carrier} · {r.claim.claimReference}</p><p>{statuses[r.data.status]} · Observed: {r.data.observedDate||'Not recorded'}</p><p>Requested: {money(r.data.requestedCents)} · Response: {r.data.responseCents===null?'Not recorded':money(r.data.responseCents)}</p>{r.sourceStale&&<p>Linked claim changed — review the original source.</p>}</div><button className="button secondary" onClick={()=>onOpen(r)}>Open supplement</button></article>)}</div>:<p>No supplements found for accessible jobs.</p>}{cursor&&<button className="button secondary" disabled={loading} onClick={()=>fetchPage(cursor)}>{loading?'Loading…':'Load more supplements'}</button>}</>}
 </section>;
}
