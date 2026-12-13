import React,{useEffect,useRef,useState} from 'react';
import {centsToDollars} from './lib/supplement-format.mjs';
import {loadReviewSupplements,sameReviewScope,verifyClaimContractReview} from './lib/claim-contract-review.mjs';

const required=['jobs:read','claims:read','supplements:read','contracts:read','deliveries:read','proposals:read','estimates:read','inspections:read','customers:read','properties:read'];
const names={draft:'Draft',prepared:'Prepared',submitted:'Reported submitted',response_received:'Reported response received',closed:'Reported closed'};
const amount=value=>'$'+centsToDollars(value);

// Separate API reads, each authorized independently; never an accounting or
// insurer reconciliation, a single snapshot, or a contract change command.
export default function ClaimContractReview({api,ctx,job,claim,onFailure}){
 const [result,setResult]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[page,setPage]=useState(0);
 const live=useRef(true),turn=useRef(0);
 useEffect(()=>()=>{live.current=false;turn.current++;},[]);
 if(!required.every(g=>ctx.grants.includes(g))||!ctx.branchIds.some(id=>id.toLowerCase()===job.branchId.toLowerCase()))return null;
 async function load(){
  if(loading)return;const current=++turn.current;setResult(null);setError('');setPage(0);setLoading(true);
  try{
   const initial=await api.session();if(!sameReviewScope(initial,ctx)||!required.every(g=>initial.grants.includes(g)))throw Error('Your workspace access changed. Refresh and try again.');
   const [freshJob,freshClaim]=await Promise.all([api.get('jobs',job.id),api.claim(claim.id)]);
   if(!freshJob||freshJob.id!==job.id||freshJob.revision!==job.revision||!freshClaim||freshClaim.id!==claim.id||freshClaim.revision!==claim.revision)throw Error('The job or claim changed. Refresh the claim and try again.');
   const [supplements,contract]=await Promise.all([loadReviewSupplements(api,claim.id),api.jobContractHandoff(job.id).catch(e=>{if(e.status===404)return null;throw e;})]);
   const [lastJob,lastClaim,finalScope]=await Promise.all([api.get('jobs',job.id),api.claim(claim.id),api.session()]);
   if(!sameReviewScope(finalScope,ctx)||!required.every(g=>finalScope.grants.includes(g))||!lastJob||lastJob.id!==freshJob.id||lastJob.revision!==freshJob.revision||!lastClaim||lastClaim.id!==freshClaim.id||lastClaim.revision!==freshClaim.revision)throw Error('Access, the job or claim changed. Refresh and try again.');
   const verified=verifyClaimContractReview({job:freshJob,claim:freshClaim,supplements,contract});
   if(live.current&&turn.current===current)setResult(verified);
  }catch(e){if(live.current&&turn.current===current){setResult(null);setError(e.message||'The review could not be completed.');onFailure?.(e);}}
  finally{if(live.current&&turn.current===current)setLoading(false);}
 }
 const items=result?.supplements??[],pages=Math.ceil(items.length/25);
 return <section className="card padded" aria-label="Claim and contract context">
  <h4>Claim and contract context</h4>
  <p>Review the job’s recorded contract handoff beside this claim’s supplement observations. These are separate reads that may change while loading; this does not reconcile amounts, establish coverage or approval, create a contract change, invoice or accounting entry.</p>
  <button className="button secondary" disabled={loading} onClick={load}>{loading?'Loading context…':result?'Refresh context':'Review contract and supplements'}</button>
  {error&&<p role="alert">{error}</p>}
  {result&&<div role="status"><p>Last loaded observations; changes elsewhere do not automatically update this view. Refresh to check again.</p><p><strong>Claim:</strong> {result.claim.data.carrier} · {result.claim.data.claimReference} · revision {result.claim.revision} (staff observations).</p>
   {result.contract?<><p><strong>Recorded contract:</strong> {result.contract.record.title} · current revision {result.contract.record.revision} · converted.</p><p>Conversion retained accepted contract revision {result.contract.conversion.contractRevision}. This handoff is synthetic and is not a legally accepted contract.</p></>:<p>No accessible controlled contract handoff was returned for this job. This does not establish whether another agreement exists.</p>}
   <p>Supplements below are staff-reported observations, each pinned to a claim revision. A reported status or amount is not insurer approval or an approved customer contract change.</p>
   {items.length?<><div className="bulk-preview-scroll"><table><thead><tr><th>Supplement</th><th>Observed status</th><th>Requested</th><th>Response observed</th><th>Claim source</th></tr></thead><tbody>{items.slice(page*25,(page+1)*25).map(item=><tr key={item.id}><td>{item.data.title}</td><td>{names[item.data.status]??'Unknown'}</td><td>{amount(item.data.requestedCents)}</td><td>{item.data.responseCents===null?'Not recorded':amount(item.data.responseCents)}</td><td>Revision {item.source.claimRevision}{item.sourceStale?' · differs from current claim':''}</td></tr>)}</tbody></table></div><div className="protected-actions"><button className="button secondary" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous supplements</button><span>Page {page+1} of {pages}</span><button className="button secondary" disabled={page+1>=pages} onClick={()=>setPage(p=>p+1)}>Next supplements</button></div></>:<p>No supplements were returned for this claim.</p>}
  </div>}
 </section>;
}
