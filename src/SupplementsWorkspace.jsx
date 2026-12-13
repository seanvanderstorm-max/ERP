import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import SupplementEvidence from './SupplementEvidence.jsx';
import SupplementContractReconciliation from './SupplementContractReconciliation.jsx';
import WorksheetSupplementLinks from './WorksheetSupplementLinks.jsx';
import SupplementPackagePreview from './SupplementPackagePreview.jsx';
import {dollarsToCents,centsToDollars} from './lib/supplement-format.mjs';

const statuses=[['draft','Draft'],['prepared','Prepared'],['submitted','Reported submitted'],['response_received','Reported response received'],['closed','Reported closed']];
const statusName=value=>statuses.find(([id])=>id===value)?.[1]??'Unknown';
const Notice=({children,error=false})=><div className={'protected-notice '+(error?'is-error':'')} role={error?'alert':'status'}>{children}</div>;
const empty=()=>({title:'',reference:'',description:'',requested:'0.00',response:'',status:'draft',observedDate:'',notes:''});
const fromRecord=record=>{const {requestedCents,responseCents,...data}=record.data;return {...data,requested:centsToDollars(requestedCents),response:responseCents===null?'':centsToDollars(responseCents)};};
const displayAmount=value=>{try{return '$'+centsToDollars(value);}catch{return 'Unavailable';}};
const valid=(record,claim)=>record&&record.claimId===claim.id&&record.jobId===claim.jobId&&record.branchId===claim.branchId&&record.source?.jobId===claim.jobId&&record.source?.branchId===claim.branchId&&Number.isSafeInteger(record.revision)&&record.revision>0&&typeof record.sourceStale==='boolean';

function SupplementForm({api,claim,record,onSaved,onCancel,onFailure}){
 const [value,setValue]=useState(()=>record?fromRecord(record):empty()),[baseline,setBaseline]=useState(record),[source,setSource]=useState(claim),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false),[review,setReview]=useState(null);
 const pending=useRef(null),alive=useRef(true);
 useEffect(()=>()=>{alive.current=false;},[]);
 const set=(key,v)=>setValue(current=>({...current,[key]:v}));
 async function submit(event){
  event.preventDefault();if(busy||conflict)return;setError('');
  if(!pending.current){
   let requestedCents,responseCents;
   try{requestedCents=dollarsToCents(value.requested);responseCents=value.response?dollarsToCents(value.response):null;if(requestedCents.length>15||responseCents?.length>15)throw Error('Amounts may not exceed $9,999,999,999,999.99.');}catch(e){setError(e.message);return;}
   const {requested,response,...data}=value;
   pending.current={key:crypto.randomUUID(),record:baseline,payload:baseline?{data:{...data,requestedCents,responseCents}}:{claimId:source.id,claimRevision:source.revision,data:{...data,requestedCents,responseCents}}};
  }
  setBusy(true);
  try{const result=await api.saveSupplement(pending.current.payload,pending.current.key,pending.current.record);if(!alive.current)return;
   const saved=result?.record;
   if(!saved?.id||saved.claimId!==claim.id||saved.jobId!==claim.jobId||saved.revision!==(baseline?baseline.revision+1:1)||baseline&&saved.id!==baseline.id)throw Error('The saved supplement could not be verified. Retry the same action.');
   pending.current=null;setUncertain(false);onSaved(saved.id);
  }catch(e){if(alive.current){const unknown=!e.status||e.status>=500;setUncertain(unknown);setConflict(e.status===409);setError(e.status===409?'The claim or supplement changed. Reload its current details and review your entries.':e.message);if(!unknown)pending.current=null;onFailure(e);}}
  finally{if(alive.current)setBusy(false);}
 }
 async function reloadConflict(){
  setBusy(true);setError('');try{
   const [freshClaim,freshRecord]=await Promise.all([api.claim(claim.id),baseline?api.supplement(baseline.id):null]);
   if(!freshClaim||freshClaim.id!==claim.id||freshClaim.jobId!==claim.jobId||!Number.isSafeInteger(freshClaim.revision)||baseline&&!valid(freshRecord,claim))throw Error('Current claim or supplement details could not be verified.');
   if(alive.current){setSource(freshClaim);setBaseline(freshRecord);setReview({claim:freshClaim,record:freshRecord});setConflict(false);}
  }catch(e){if(alive.current){setError(e.message);onFailure(e);}}finally{if(alive.current)setBusy(false);}
 }
 return <section className="card padded protected-form"><h4>{record?'Edit supplement':'New supplement'}</h4><Notice>These are staff observations only. Saving does not submit a supplement or create an invoice, receivable, payment or accounting entry.</Notice>
  {error&&<Notice error>{error}</Notice>}{uncertain&&<Notice>The save may have completed. Retry the same action before changing anything. If you leave, inspect this claim’s supplements before creating another.</Notice>}
  {review&&<Notice>Current claim: {review.claim.data.carrier} · {review.claim.data.claimReference} · revision {review.claim.revision}.{review.record?` Current supplement: ${review.record.data.title}, ${statusName(review.record.data.status)}, requested ${displayAmount(review.record.data.requestedCents)}, revision ${review.record.revision}.`:''} Your entered values remain below; review them before saving.</Notice>}
  <form onSubmit={submit}><fieldset disabled={busy||uncertain||conflict}>
   <label><span className="protected-label">Supplement title</span><input aria-label="Supplement title" required maxLength={200} value={value.title} onChange={e=>set('title',e.target.value)}/></label>
   <label><span className="protected-label">Supplement reference</span><input aria-label="Supplement reference" maxLength={120} value={value.reference} onChange={e=>set('reference',e.target.value)}/></label>
   <label><span className="protected-label">Description</span><textarea aria-label="Supplement description" maxLength={4000} value={value.description} onChange={e=>set('description',e.target.value)}/></label>
   <label><span className="protected-label">Requested amount observed ($)</span><input aria-label="Requested amount observed" inputMode="decimal" required maxLength={18} value={value.requested} onChange={e=>set('requested',e.target.value)}/></label>
   <label><span className="protected-label">Response amount observed ($, optional)</span><input aria-label="Response amount observed" inputMode="decimal" maxLength={18} value={value.response} onChange={e=>set('response',e.target.value)}/></label>
   <label><span className="protected-label">Observed supplement status</span><select aria-label="Observed supplement status" value={value.status} onChange={e=>set('status',e.target.value)}>{statuses.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <label><span className="protected-label">Date observed</span><input aria-label="Supplement date observed" type="date" max={localCalendarDay()} value={value.observedDate} onChange={e=>set('observedDate',e.target.value)}/></label>
   <label><span className="protected-label">Supplement notes</span><textarea aria-label="Supplement notes" maxLength={4000} value={value.notes} onChange={e=>set('notes',e.target.value)}/><small>Do not enter policy numbers, Social Security numbers, banking details or medical information.</small></label>
  </fieldset><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry same supplement save':'Save supplement'}</button>{conflict?<button type="button" className="button secondary" disabled={busy} onClick={reloadConflict}>Reload current details</button>:<button type="button" className="button secondary" disabled={busy||uncertain} onClick={onCancel}>Cancel</button>}</div></form>
 </section>;
}

export default function SupplementsWorkspace(props){
 return <div id={'claim-supplements-'+props.claim.id}><Workspace {...props}/></div>;
}

function Workspace({api,ctx,claim,job,onFailure,initialSupplementId=null,initialEvidenceId=null}){
 const [packageGeneration,setPackageGeneration]=useState(0);
 const packageChanged=()=>setPackageGeneration(n=>n+1);
 const write=ctx.grants.includes('supplements:write')&&job.state!=='archived';
 const [records,setRecords]=useState([]),[selected,setSelected]=useState(null),[history,setHistory]=useState([]),[mode,setMode]=useState('list'),[savedId,setSavedId]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const epoch=useRef(0),alive=useRef(true);
 useEffect(()=>()=>{alive.current=false;epoch.current++;},[]);
 const load=useCallback(async(selectedId=null)=>{
  const token=++epoch.current;setLoading(true);setError('');
  try{const [list,detail,versions]=await Promise.all([api.supplements(claim.id),selectedId?api.supplement(selectedId):null,selectedId?api.supplementVersions(selectedId):[]]);
   if(!Array.isArray(list)||list.some(r=>!valid(r,claim))||selectedId&&(!valid(detail,claim)||detail.id!==selectedId||!Array.isArray(versions)||versions.some(v=>v.snapshot?.id!==selectedId||v.snapshot?.claimId!==claim.id||v.snapshot?.jobId!==claim.jobId)))throw Error('The supplement details could not be verified.');
   if(alive.current&&token===epoch.current){setRecords(list);setSelected(detail);setHistory(versions);setSavedId(null);setMode(selectedId?'detail':'list');}
  }catch(e){if(alive.current&&token===epoch.current){setRecords([]);setSelected(null);setHistory([]);setError(e.message);onFailure(e);}}finally{if(alive.current&&token===epoch.current)setLoading(false);}
 },[api,claim,onFailure]);
 useEffect(()=>{void load(initialSupplementId);return()=>{epoch.current++;};},[load,initialSupplementId]);
 if(mode==='saved')return <section><h3>Supplement saved</h3><Notice>Reload the saved supplement before continuing. If you leave, inspect this claim’s supplements before creating another.</Notice>{error&&<Notice error>{error}</Notice>}<button className="button secondary" disabled={loading} onClick={()=>load(savedId)}>{loading?'Loading…':'Reload saved supplement'}</button></section>;
 if(mode==='create'||mode==='edit')return <SupplementForm key={selected?.id??claim.id} {...{api,claim,onFailure}} record={mode==='edit'?selected:null} onSaved={id=>{setSavedId(id);setMode('saved');void load(id);}} onCancel={()=>load(selected?.id??null)}/>;
 return <section><div className="section-head"><div><h3>Claim supplements</h3><p>Record proposed amounts and responses observed by staff.</p></div><button className="button secondary" disabled={loading} onClick={()=>load(selected?.id??null)}>Refresh supplements</button></div>
  <Notice>All amounts and statuses are manually observed. Nothing is sent to an insurer or posted to accounting.</Notice>{error&&<Notice error>{error}</Notice>}
  {loading?<Notice>Loading supplements…</Notice>:selected?<><button className="text-button" onClick={()=>load()}>Back to supplements</button><h4>{selected.data.title}</h4><p>{statusName(selected.data.status)} · revision {selected.revision}</p>{selected.sourceStale&&<Notice error>The linked claim has changed since this supplement was created. Review the pinned claim details before relying on this record.</Notice>}<p>Linked claim revision {selected.source.claimRevision} · {selected.source.claimSnapshot?.data?.carrier} {selected.source.claimSnapshot?.data?.claimReference}</p><p>Requested: {displayAmount(selected.data.requestedCents)} · Response: {selected.data.responseCents===null?'Not recorded':displayAmount(selected.data.responseCents)}</p><p>Reference: {selected.data.reference||'Not recorded'} · Observed: {selected.data.observedDate||'Not recorded'}</p><p>{selected.data.description||'No description recorded.'}</p><p>{selected.data.notes||'No notes recorded.'}</p>{write&&<button className="button secondary" onClick={()=>setMode('edit')}>Edit supplement</button>}<h4>Retained supplement history</h4>{history.length?<ol className="crm-history">{[...history].reverse().map(v=><li key={v.id}><details><summary>Revision {v.number}</summary><p>{v.snapshot?.data?.title} · {statusName(v.snapshot?.data?.status)} · requested {displayAmount(v.snapshot?.data?.requestedCents)}</p><p>{v.snapshot?.data?.notes||'No notes recorded.'}</p></details></li>)}</ol>:<p>No history available.</p>}<SupplementPackagePreview key={JSON.stringify(['package',ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,selected.id,selected.revision])} {...{api,ctx,claim,onFailure}} write={write} supplement={selected} generation={packageGeneration}/><WorksheetSupplementLinks onLinkSaved={packageChanged} key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,selected.id,selected.revision])} {...{api,ctx,claim,job,onFailure}} supplement={selected} onChooseSupplement={()=>load()}/><SupplementContractReconciliation key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.grants,ctx.branchIds,claim.id,claim.revision,job.id,job.revision,selected.id,selected.revision])} {...{api,ctx,claim,job,onFailure}} supplement={selected}/><SupplementEvidence onEvidenceSaved={packageChanged} key={selected.id+'-'+selected.revision} {...{api,ctx,job,onFailure}} supplement={selected} initialEvidenceId={initialSupplementId===selected.id?initialEvidenceId:null}/></>:<>{write&&<div className="protected-actions"><button className="button primary" onClick={()=>setMode('create')}>New supplement</button></div>}{records.length?<div className="protected-records">{records.map(r=><article key={r.id}><div><strong>{r.data.title}</strong><p>{statusName(r.data.status)} · requested {displayAmount(r.data.requestedCents)} · revision {r.revision}</p>{r.sourceStale&&<p>Linked claim changed — review source</p>}</div><button className="button secondary" onClick={()=>load(r.id)}>Open supplement</button></article>)}</div>:<p>No supplements recorded for this claim. Create a draft supplement here to link approved worksheet lines.</p>}</>}
 </section>;
}
