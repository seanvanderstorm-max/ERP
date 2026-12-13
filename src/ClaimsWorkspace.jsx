import {localCalendarDay} from './lib/workspace-overview.mjs';
import ClaimHandoff from './ClaimHandoff.jsx';
import HeldChecks from './HeldChecks.jsx';
import DepreciationFile from './DepreciationFile.jsx';
import CollectionApplications from './CollectionApplications.jsx';
import CollectionDisputes from './CollectionDisputes.jsx';
import CarrierEstimate from './CarrierEstimate.jsx';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import SupplementQueue from './SupplementQueue.jsx';
import EvidenceQueue from './EvidenceQueue.jsx';
import CarrierRequestQueue from './CarrierRequestQueue.jsx';
import ClaimContractReview from './ClaimContractReview.jsx';
import CustomerAuthorityQueue from './CustomerAuthorityQueue.jsx';
import ClaimCollectionObservations from './ClaimCollectionObservations.jsx';

const statuses=[['reported','Reported'],['filed','Filed'],['inspection_scheduled','Inspection scheduled'],['under_review','Under review'],['decision_received','Decision received'],['closed','Closed']];
const statusName=value=>statuses.find(([id])=>id===value)?.[1]??value;
const Notice=({children,error=false})=><div className={'protected-notice '+(error?'is-error':'')} role={error?'alert':'status'}>{children}</div>;
const blank=()=>({carrier:'',claimReference:'',lossDate:'',adjusterName:'',adjusterContact:'',status:'reported',notes:''});

function ClaimForm({job,record,api,onSaved,onCancel,onFailure}){
 const [value,setValue]=useState(()=>record?{...record.data}:blank()),[currentJob,setCurrentJob]=useState(job),[currentRecord,setCurrentRecord]=useState(record),[review,setReview]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false);
 const pending=useRef(null),alive=useRef(true),locked=busy||uncertain||conflict;
 useEffect(()=>()=>{alive.current=false;},[]);
 const set=(key,v)=>setValue(current=>({...current,[key]:v}));
 async function submit(event){
  event.preventDefault();if(busy||conflict)return;setBusy(true);setError('');
  pending.current??={key:crypto.randomUUID(),payload:currentRecord?{data:value}:{jobId:currentJob.id,jobRevision:currentJob.revision,data:value},record:currentRecord};
  try{
   const result=await api.saveClaim(pending.current.payload,pending.current.key,pending.current.record);
   if(!alive.current)return;
   if(!result?.record?.id||result.record.jobId!==job.id||result.record.revision!==(currentRecord?currentRecord.revision+1:1)||currentRecord&&result.record.id!==currentRecord.id)throw Error('The saved claim could not be verified. Retry the same action.');
   pending.current=null;setUncertain(false);onSaved(result.record.id);
  }catch(e){if(alive.current){setError(e.status===409?'The claim or job changed. Refresh and review the current record.':e.message);setConflict(e.status===409);const unknown=!e.status||e.status>=500;setUncertain(unknown);if(!unknown)pending.current=null;onFailure(e);}}
  finally{if(alive.current)setBusy(false);}
 }
 async function reloadConflict(){
  setBusy(true);setError('');try{
   const [freshJob,freshRecord]=await Promise.all([api.get('jobs',job.id),record?api.claim(record.id):null]);
   if(!freshJob||freshJob.id!==job.id||freshJob.branchId!==job.branchId||!Number.isSafeInteger(freshJob.revision)||freshJob.state==='archived'||record&&(!freshRecord||freshRecord.id!==record.id||freshRecord.jobId!==job.id||freshRecord.branchId!==job.branchId||!Number.isSafeInteger(freshRecord.revision)))throw Error('The current job or claim is unavailable. Refresh the workspace to review access or status.');
   if(freshJob.customerId!==job.customerId||freshJob.propertyId!==job.propertyId)throw Error('The job customer or property changed. Your entries are retained here; copy them and review the job identity before starting again.');
   if(alive.current){setCurrentJob(freshJob);setCurrentRecord(freshRecord);setReview({job:freshJob,record:freshRecord});setConflict(false);}
  }catch(e){if(alive.current){setError(e.message);onFailure(e);}}finally{if(alive.current)setBusy(false);}
 }
 const date=localCalendarDay();
 return <section className="card padded protected-form"><h2>{record?'Edit insurance claim':'New insurance claim'}</h2><p>{job.number} · {job.name}</p>
  <Notice>Record your observations only. This does not send anything to an insurer, determine coverage, or create an invoice or financial entry.</Notice>
  {error&&<Notice error>{error}</Notice>}{uncertain&&<Notice>The save may have completed. Retry the same action before changing anything. If you leave, inspect this job’s claim history before creating another.</Notice>}{review&&<Notice>Current job: {review.job.number} · {review.job.name} · revision {review.job.revision}.{review.record?` Current claim: ${review.record.data.carrier} · ${review.record.data.claimReference} · ${statusName(review.record.data.status)} · revision ${review.record.revision}.`:''} Your entered values remain below; review them before saving.</Notice>}
  <form onSubmit={submit}><fieldset disabled={locked}>
   <label><span className="protected-label">Insurance carrier</span><input aria-label="Insurance carrier" required maxLength={200} value={value.carrier} onChange={e=>set('carrier',e.target.value)}/></label>
   <label><span className="protected-label">Claim reference</span><input aria-label="Claim reference" required maxLength={120} value={value.claimReference} onChange={e=>set('claimReference',e.target.value)}/></label>
   <label><span className="protected-label">Loss date</span><input aria-label="Loss date" type="date" required max={date} value={value.lossDate} onChange={e=>set('lossDate',e.target.value)}/></label>
   <label><span className="protected-label">Observed claim status</span><select aria-label="Observed claim status" value={value.status} onChange={e=>set('status',e.target.value)}>{statuses.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <label><span className="protected-label">Adjuster name</span><input aria-label="Adjuster name" maxLength={160} value={value.adjusterName} onChange={e=>set('adjusterName',e.target.value)}/></label>
   <label><span className="protected-label">Adjuster contact</span><input aria-label="Adjuster contact" maxLength={200} value={value.adjusterContact} onChange={e=>set('adjusterContact',e.target.value)}/></label>
   <label><span className="protected-label">Claim notes</span><textarea aria-label="Claim notes" maxLength={4000} value={value.notes} onChange={e=>set('notes',e.target.value)}/><small>Do not enter policy numbers, Social Security numbers, banking details or medical information in these fields.</small></label>
  </fieldset><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry same claim save':'Save claim'}</button>{conflict?<button type="button" className="button secondary" onClick={reloadConflict} disabled={busy}>Reload current claim and job</button>:<button type="button" className="button secondary" onClick={onCancel} disabled={busy||uncertain}>Cancel</button>}</div></form>
 </section>;
}

export default function ClaimsWorkspace({api,ctx,data,onFailure,initialJobId,initialClaimId,onOpenContracts}){
 const [queuedJob,setQueuedJob]=useState(null);
 const loadedJobs=data.jobs??[],jobs=queuedJob&&ctx.branchIds.some(id=>id.toLowerCase()===queuedJob.branchId.toLowerCase())&&!loadedJobs.some(j=>j.id===queuedJob.id)?[...loadedJobs,queuedJob]:loadedJobs;
 const allowed=ctx.grants.includes('claims:read')&&ctx.grants.includes('jobs:read'),write=ctx.grants.includes('claims:write');
 const [jobId,setJobId]=useState(initialJobId||jobs[0]?.id||''),[records,setRecords]=useState([]),[selected,setSelected]=useState(null),[history,setHistory]=useState([]),[mode,setMode]=useState('list'),[search,setSearch]=useState(''),[loading,setLoading]=useState(false),[error,setError]=useState(''),[savedId,setSavedId]=useState(null);
 const [queueOpen,setQueueOpen]=useState(false);
 const epoch=useRef(0),live=useRef(true),initialJump=useRef(initialClaimId);const job=jobs.find(j=>j.id===jobId);
 useEffect(()=>{live.current=true;return ()=>{live.current=false;epoch.current++;};},[]);
 useEffect(()=>{
  if(!allowed||!initialJobId||jobId!==initialJobId||job)return;
  let active=true;
  api.get('jobs',initialJobId).then(record=>{
   if(record?.id!==initialJobId||!ctx.branchIds.some(id=>id.toLowerCase()===record.branchId.toLowerCase()))throw Error('The selected job is unavailable.');
   if(active)setQueuedJob(record);
  }).catch(e=>{if(active){setError(e.message);onFailure(e);}});
  return ()=>{active=false;};
 },[api,allowed,initialJobId,jobId,job,ctx.branchIds,onFailure]);
 const load=useCallback(async(selectedId=null)=>{
  if(!allowed||!jobId)return;const token=++epoch.current;setLoading(true);setError('');
  try{const [list,detail,versions]=await Promise.all([api.claims(jobId),selectedId?api.claim(selectedId):null,selectedId?api.claimVersions(selectedId):[]]);
   if(!Array.isArray(list)||list.some(r=>!r?.id||r.jobId!==jobId)||selectedId&&(!detail||detail.id!==selectedId||detail.jobId!==jobId||!Number.isSafeInteger(detail.revision)||!Array.isArray(versions)))throw Error('The claim history could not be verified.');
   if(live.current&&token===epoch.current){setRecords(list);setSelected(detail);setHistory(versions);setSavedId(null);setMode(selectedId?'detail':'list');}
  }catch(e){if(live.current&&token===epoch.current){setRecords([]);setSelected(null);setHistory([]);setError(e.message);onFailure(e);}}finally{if(live.current&&token===epoch.current)setLoading(false);}
 },[allowed,api,jobId,onFailure]);
 useEffect(()=>{if(allowed&&job){void load(initialJump.current??null);}return()=>{epoch.current++;};},[allowed,job,load]);
 if(!allowed)return <Notice>This session needs job and insurance claim read access.</Notice>;
 const openQueueItem=(r,evidence=false)=>{
  onOpenContracts({section:'supplements',jobId:r.jobId,branchId:r.branchId,claimId:r.claimId,supplementId:evidence?r.supplementId:r.id,evidenceId:evidence?r.id:null});
 };
 const openAuthorityItem=async (r,signal)=>{
  const scopedJob=jobs.find(j=>j.id===r.jobId)??await api.get('jobs',r.jobId);
  if(signal.aborted||!live.current)return;
  if(!scopedJob||scopedJob.id!==r.jobId||scopedJob.branchId!==r.branchId||!ctx.branchIds.some(b=>b.toLowerCase()===r.branchId.toLowerCase()))throw Error('This job is unavailable in the selected branch. Refresh the queue.');
  onOpenContracts({section:'changes',jobId:r.jobId,branchId:r.branchId,claimId:r.claimId,amendment:r});
 };
 const queueKey=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants]);
 const canReadAuthority=ctx.grants.includes('supplements:read')&&ctx.grants.includes('contracts:read');
 if(queueOpen==='authority'&&canReadAuthority)return <CustomerAuthorityQueue key={queueKey} {...{api,ctx,onFailure}} onBack={()=>setQueueOpen(false)} onOpen={openAuthorityItem}/>;
 if(queueOpen==='supplement'&&ctx.grants.includes('supplements:read'))return <SupplementQueue key={queueKey} {...{api,ctx,onFailure}} onBack={()=>setQueueOpen(false)} onOpen={r=>openQueueItem(r)}/>;
 if(queueOpen==='evidence'&&ctx.grants.includes('supplements:read'))return <EvidenceQueue key={queueKey} {...{api,ctx,onFailure}} onBack={()=>setQueueOpen(false)} onOpen={r=>openQueueItem(r,true)}/>;
 if(queueOpen==='requests'&&ctx.grants.includes('supplements:read'))return <CarrierRequestQueue key={queueKey} {...{api,ctx,onFailure}} onBack={()=>setQueueOpen(false)}/>;
 const requestQueueButton=<><button className="button secondary" onClick={()=>setQueueOpen('requests')}>Unanswered carrier requests</button>
  {canReadAuthority&&<button className="button secondary" onClick={()=>setQueueOpen('authority')}>Customer authority queue</button>}</>;
 if(!jobs.length&&!initialJobId)return <section className="card padded"><h2>Insurance claims</h2><p>No accessible jobs are currently loaded. Refresh the workspace before recording a claim.</p>{ctx.grants.includes('supplements:read')&&<div className="protected-actions"><button className="button secondary" onClick={()=>setQueueOpen('supplement')}>Supplement follow-up</button><button className="button secondary" onClick={()=>setQueueOpen('evidence')}>Evidence follow-up</button>{requestQueueButton}</div>}</section>;
 if(!job)return <Notice error={!!error}>{error||'Loading the selected job…'}</Notice>;
 if(mode==='saved')return <section className="card padded"><h2>Claim saved</h2><Notice>The claim was saved. Reload its retained details before continuing; if you leave, inspect this job’s claim history before creating another.</Notice>{error&&<Notice error>{error}</Notice>}<button className="button secondary" disabled={loading} onClick={()=>load(savedId)}>{loading?'Loading claim…':'Reload saved claim'}</button></section>;
 if((mode==='create'||mode==='edit')&&(!selected||mode==='edit'))return <ClaimForm key={selected?.id??job.id} {...{api,job,onFailure}} record={mode==='edit'?selected:null} onSaved={id=>{setSavedId(id);setMode('saved');void load(id);}} onCancel={()=>load(selected?.id??null)}/>;
 const openContractWork=section=>onOpenContracts({section,jobId:job.id,branchId:job.branchId,claimId:selected.id});
 const filtered=records.filter(r=>[r.data?.carrier,r.data?.claimReference,r.data?.status,r.data?.adjusterName].some(v=>String(v??'').toLowerCase().includes(search.toLowerCase())));
 return <section className="card padded"><div className="section-head"><div><h2>Insurance claims</h2><p>Track claim details and observed insurer status for a job.</p></div><button className="button secondary" onClick={()=>load(selected?.id??null)} disabled={loading}>Refresh claims</button></div>
  {ctx.grants.includes('supplements:read')&&<div className="protected-actions"><button className="button secondary" onClick={()=>setQueueOpen('supplement')}>Supplement follow-up</button><button className="button secondary" onClick={()=>setQueueOpen('evidence')}>Evidence follow-up</button>{requestQueueButton}</div>}
  <Notice>Internal observations only. Claim records do not notify the insurer, establish coverage or post financial transactions.</Notice>
  {error&&<Notice error>{error}</Notice>}
  <label><span className="protected-label">Job</span><select aria-label="Claim job" value={jobId} onChange={e=>{epoch.current++;initialJump.current=null;setRecords([]);setSelected(null);setHistory([]);setError('');setLoading(true);setJobId(e.target.value);setMode('list');setSearch('');}} disabled={loading}>{jobs.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}{j.state==='archived'?' (archived)':''}</option>)}</select></label>
  {loading?<Notice>Loading claims…</Notice>:selected?<><button className="text-button" onClick={()=>{initialJump.current=null;load();}}>Back to claims</button><h3>{selected.data.carrier} · {selected.data.claimReference}</h3><p><strong>{statusName(selected.data.status)} · revision {selected.revision}</strong></p><p>Loss date: {selected.data.lossDate}</p><p>Adjuster: {selected.data.adjusterName||'Not recorded'} · {selected.data.adjusterContact||'No contact recorded'}</p><p>{selected.data.notes||'No claim notes recorded.'}</p>{write&&job.state!=='archived'&&<button className="button secondary" onClick={()=>setMode('edit')}>Edit claim</button>}<h4>Retained claim history</h4>{history.length?<ol className="crm-history">{[...history].reverse().map(v=><li key={v.number}><details><summary>Revision {v.number} · {v.action}</summary><p>{v.snapshot?.data?.carrier} · {v.snapshot?.data?.claimReference} · {statusName(v.snapshot?.data?.status)}</p><p>{v.snapshot?.data?.notes||'No claim notes recorded.'}</p></details></li>)}</ol>:<p>No history available.</p>}<ClaimHandoff {...{api,ctx,onFailure}} claim={selected}/>{ctx.grants.includes('claim-collections:read')&&<ClaimCollectionObservations {...{api,ctx,job,onFailure}} claim={selected}/>}<HeldChecks {...{api,ctx,job,onFailure}} claim={selected}/><CollectionDisputes {...{api,ctx,job,onFailure}}/><CollectionApplications {...{api,ctx,onFailure}} claim={selected}/><DepreciationFile {...{api,ctx,onFailure}} claim={selected}/><CarrierEstimate {...{api,ctx,onFailure}} onOpenSupplements={()=>openContractWork('supplements')} claim={selected} archived={job.state==='archived'}/>{ctx.grants.includes('supplements:read')&&<nav className="protected-actions" aria-label="Contract work for this claim">
    <button className="button secondary" onClick={()=>openContractWork('supplements')}>Open supplements in Contracts</button>
    {canReadAuthority&&<button className="button secondary" onClick={()=>openContractWork('changes')}>Open change orders in Contracts</button>}
  </nav>}<ClaimContractReview key={queueKey+':'+selected.id+':'+selected.revision+':'+job.id+':'+job.revision} {...{api,ctx,job,onFailure}} claim={selected}/></>:<><div className="protected-actions">{write&&job.state!=='archived'&&<button className="button primary" onClick={()=>{setSelected(null);setMode('create');}}>New insurance claim</button>}</div><label><span className="protected-label">Search this job’s claims</span><input aria-label="Search claims" value={search} onChange={e=>setSearch(e.target.value)}/></label>{filtered.length?<div className="protected-records">{filtered.map(r=><article key={r.id}><div><strong>{r.data.carrier} · {r.data.claimReference}</strong><p>{statusName(r.data.status)} · loss {r.data.lossDate} · revision {r.revision}</p></div><button className="button secondary" onClick={()=>{initialJump.current=r.id;load(r.id);}}>Open claim</button></article>)}</div>:<div className="protected-empty"><h3>{search?'No matching claims':'No claims recorded for this job'}</h3><p>Keep the carrier, claim reference, loss date and observed status together.</p></div>}</>}
 </section>;
}
