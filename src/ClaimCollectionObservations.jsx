import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {centsToDollars} from './lib/supplement-format.mjs';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {collectionPendingScope,collectionPendingTarget,readCollectionPending,armCollectionPending,clearCollectionPending,newCollectionPending} from './lib/claim-collection-pending.mjs';
import {collectionCategories,collectionStatuses,collectionParties,collectionStages,collectionLabel,emptyCollectionObservation,collectionFormFromRecord,collectionFormPayload,verifyCollectionObservation} from './lib/claim-collection-observation.mjs';
import {listAllCollectionObservations as listAll,allCollectionObservationHistory as historyAll} from './lib/claim-collection-pages.mjs';

const Notice=({children,error=false})=><div className={'protected-notice '+(error?'is-error':'')} role={error?'alert':'status'}>{children}</div>;
const access=(ctx,claim,write=false)=>Array.isArray(ctx?.branchIds)&&Array.isArray(ctx?.grants)&&typeof claim?.branchId==='string'&&ctx.branchIds.some(x=>typeof x==='string'&&x.toLowerCase()===claim.branchId.toLowerCase())&&['jobs:read','claims:read','claim-collections:read',...(write?['claims:write','claim-collections:write']:[])].every(g=>ctx.grants.includes(g));
const fail=()=>{throw Error('The observation history could not be verified. Refresh and try again.');};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const same=(a,b)=>uuid(a)&&uuid(b)&&a.toLowerCase()===b.toLowerCase();

function ObservationForm({api,ctx,claim,job,record,recovery,pendingScope,onSaved,onCancel,onFailure}){
 const [value,setValue]=useState(()=>record?collectionFormFromRecord(record):emptyCollectionObservation()),[baseline,setBaseline]=useState(record),[source,setSource]=useState(claim),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false),[inspectedDetails,setInspectedDetails]=useState(null);
 const pending=useRef(null),alive=useRef(true),submitting=useRef(false);useEffect(()=>()=>{alive.current=false;},[]);
 const set=(key,next)=>setValue(v=>({...v,[key]:next}));
 async function submit(event){
  event.preventDefault();if(busy||conflict||submitting.current)return;setError('');
  if(!pending.current){try{const data=collectionFormPayload(value),original=baseline?{...baseline,revision:recovery?.expectedRevision??baseline.revision}:null;pending.current={key:recovery?.requestKey??crypto.randomUUID(),baseline:original,marker:recovery??null,payload:original?{data}:{claimId:source.id,claimRevision:recovery?.claimRevision??source.revision,data}};}catch(e){setError(e.message);return;}}
  submitting.current=true;setBusy(true);let sent=false,commandReturned=false;
  try{
   const command=await api.beginCollectionObservationSave(ctx,claim.branchId),current=command.context;if(!sameReviewScope(current,ctx)||!access(current,claim,true))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   if(!alive.current)return;
   if(!pending.current.marker){const marker=await newCollectionPending(pendingScope,{requestKey:pending.current.key,record:pending.current.baseline,claimRevision:source.revision});if(!alive.current)return;armCollectionPending(pendingScope,marker);pending.current.marker=marker;}
   else if(JSON.stringify(readCollectionPending(pendingScope))!==JSON.stringify(pending.current.marker))throw Error('The saved retry marker changed. Inspect the current observations before continuing.');
   if(!alive.current)return;
   sent=true;const out=await command.send(pending.current.payload,pending.current.key,pending.current.baseline),saved=out?.record;commandReturned=true;
   const verified=verifyCollectionObservation({...saved,sourceStale:out?.sourceStale},source,current);
   if(verified.revision!==(pending.current.baseline?pending.current.baseline.revision+1:1)||pending.current.baseline&&!same(verified.id,pending.current.baseline.id))throw Error('The saved observation could not be verified. Retry the same action.');
   const final=await api.session();if(!sameReviewScope(final,current)||!access(final,claim,true))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   if(alive.current){clearCollectionPending(pendingScope,pending.current.marker);pending.current=null;setUncertain(false);onSaved(verified.id);}
  }catch(e){if(alive.current){const unknown=sent||commandReturned||!!pending.current?.marker;setUncertain(unknown);setConflict(e.status===409);if(e.status===409)setInspectedDetails(null);setError(e.status===409?'The saved request conflicts with current information. Inspect the observations before deciding what to do.':e.message);if(!unknown)pending.current=null;onFailure?.(e);}}
  finally{submitting.current=false;if(alive.current)setBusy(false);}
 }
 async function reload(){
  setBusy(true);setError('');try{
   const current=await api.session();if(!sameReviewScope(current,ctx)||!access(current,claim,true))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   const [freshClaim,freshRecord]=await Promise.all([api.claim(claim.id),baseline?api.collectionObservation(baseline.id):null]);
   if(!freshClaim||!same(freshClaim.id,claim.id)||!same(freshClaim.jobId,job.id)||!same(freshClaim.branchId,job.branchId)||!Number.isSafeInteger(freshClaim.revision)||freshClaim.revision<1)fail();
   if(baseline&&(!freshRecord||!same(freshRecord.id,baseline.id)))fail();if(freshRecord)verifyCollectionObservation(freshRecord,freshClaim,current);
   const final=await api.session();if(!sameReviewScope(final,current)||!access(final,claim,true))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   if(alive.current){setSource(freshClaim);setBaseline(freshRecord);setInspectedDetails({claim:freshClaim,record:freshRecord});const unresolved=uncertain||!!pending.current?.marker;setConflict(unresolved);setError(unresolved?'Current details were reloaded. The unresolved save warning remains; return to observations to inspect it before deciding what to do.':'Current details were reloaded. Review your entries before saving.');}
  }catch(e){if(alive.current){setError(e.message);onFailure?.(e);}}finally{if(alive.current)setBusy(false);}
 }
 const claimChanged=!!inspectedDetails&&inspectedDetails.claim.revision!==claim.revision;
 const options=(items)=>items.map(([key,label])=><option value={key} key={key}>{label}</option>);
 return <section className="card padded protected-form"><h4>{record?'Edit collection observation':'New collection observation'}</h4>
  <Notice>These are staff reports only. Saving does not verify a check, deposit or cash availability, send anything, or create an invoice, receivable or accounting entry.</Notice>
  {error&&<Notice error>{error}</Notice>}{uncertain&&<Notice>{conflict?'The save may have completed. Inspect the current details and return to observations before deciding how to handle the unresolved warning.':'The save may have completed. Retry the same action before changing it; if you leave, inspect the claim’s observations before creating another.'}</Notice>}
  {inspectedDetails&&<section aria-label="Reloaded current details"><h5>Reloaded current details</h5><p>Current claim revision: {inspectedDetails.claim.revision}</p>{inspectedDetails.record?<><p>Observation revision: {inspectedDetails.record.revision} · {inspectedDetails.record.data.title}</p><p>{collectionLabel(collectionCategories,inspectedDetails.record.data.category)} · {collectionLabel(collectionStatuses,inspectedDetails.record.data.status)}</p><p>Reported party: {collectionLabel(collectionParties,inspectedDetails.record.data.partyRole)}{inspectedDetails.record.data.partyName?' · '+inspectedDetails.record.data.partyName:''}</p><p>Reported amount: {inspectedDetails.record.data.amountCents===null?'Not recorded':'$'+centsToDollars(inspectedDetails.record.data.amountCents)} · {collectionLabel(collectionStages,inspectedDetails.record.data.fundsStage)}</p><p>Observed: {inspectedDetails.record.data.observedDate||'Not recorded'} · Follow-up: {inspectedDetails.record.data.followUpDate||'Not recorded'}</p><p>{inspectedDetails.record.data.notes||'No notes recorded.'}</p></>:<p>No existing observation was selected. Inspect the observations list before creating another.</p>}</section>}
  {claimChanged&&<Notice>The claim changed. Use Refresh claims above to load its current details and inspect the unresolved save warning. The warning remains in this browser tab, but your unsaved entries below will be lost.</Notice>}
  <form onSubmit={submit}><fieldset disabled={busy||uncertain||conflict}>
   <label><span className="protected-label">Observation title</span><input aria-label="Collection observation title" required maxLength={200} value={value.title} onChange={e=>set('title',e.target.value)}/></label>
   <label><span className="protected-label">Reported category</span><select aria-label="Collection category" value={value.category} onChange={e=>set('category',e.target.value)}>{options(collectionCategories)}</select></label>
   <label><span className="protected-label">Reported status</span><select aria-label="Collection status" value={value.status} onChange={e=>set('status',e.target.value)}>{options(collectionStatuses)}</select></label>
   <label><span className="protected-label">Reported party role</span><select aria-label="Collection party role" value={value.partyRole} onChange={e=>set('partyRole',e.target.value)}>{options(collectionParties)}</select></label>
   <label><span className="protected-label">Reported party name</span><input aria-label="Collection party name" maxLength={200} value={value.partyName} onChange={e=>set('partyName',e.target.value)}/></label>
   <label><span className="protected-label">Reported amount ($, optional)</span><input aria-label="Collection amount reported" inputMode="decimal" maxLength={18} value={value.amount} onChange={e=>set('amount',e.target.value)}/></label>
   <label><span className="protected-label">Reported funds stage</span><select aria-label="Collection funds stage" value={value.fundsStage} onChange={e=>set('fundsStage',e.target.value)}>{options(collectionStages)}</select></label>
   <label><span className="protected-label">Date observed</span><input aria-label="Collection date observed" type="date" max={localCalendarDay()} value={value.observedDate} onChange={e=>set('observedDate',e.target.value)}/></label>
   <label><span className="protected-label">Follow-up date</span><input aria-label="Collection follow-up date" type="date" value={value.followUpDate} onChange={e=>set('followUpDate',e.target.value)}/></label>
   <label><span className="protected-label">Observation notes</span><textarea aria-label="Collection notes" maxLength={4000} value={value.notes} onChange={e=>set('notes',e.target.value)}/><small>Do not enter bank account numbers, policy numbers, Social Security numbers or medical information.</small></label>
  </fieldset><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry same observation save':'Save observation'}</button>{conflict&&<button type="button" className="button secondary" disabled={busy} onClick={reload}>Reload current details</button>}{!claimChanged&&(!conflict||inspectedDetails)&&<button type="button" className="button secondary" disabled={busy} onClick={onCancel}>{uncertain?'Return to observations':'Cancel'}</button>}</div></form>
 </section>;
}

function CollectionExportButton({api,ctx,claim,onFailure}){
 const active=useRef(null);
 const [pending,setPending]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[api]);
 async function download(){
  if(active.current)return;
  const controller=new AbortController();
  active.current=controller;setPending(true);setMessage('');setError('');
  try{
   const {blob,exportId,count}=await api.exportClaimObservations(ctx,claim,controller.signal);
   if(active.current!==controller||controller.signal.aborted)return;
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   try{
    link.href=url;link.download='roofus-claim-observations-'+exportId+'.ndjson';
    document.body.appendChild(link);link.click();
    setMessage('Download started for '+count+' '+(count===1?'observation.':'observations.'));
   }finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }catch(e){
   if(active.current!==controller||controller.signal.aborted)return;
   if(e.status===413)setError('This claim exceeds the 32 MiB download limit. You can still open individual observations and their history here.');
   else if(e.status===401||e.status===403)setError('Your collection export access changed. Refresh to check your access.');
   else setError('The download could not be completed. Please retry.');
   if(e.status===401||e.status===403)onFailure?.(e);
  }finally{if(active.current===controller){active.current=null;setPending(false);}}
 }
 function cancel(){active.current?.abort();active.current=null;setPending(false);setMessage('Download canceled.');}
 return <div><div className="protected-actions"><button type="button" className="button secondary" disabled={pending} onClick={download}>{pending?'Preparing download…':'Download claim observations'}</button>{pending&&<button type="button" className="text-button" onClick={cancel}>Cancel download</button>}</div>
  {message&&<p role="status">{message}</p>}{error&&<Notice error>{error}</Notice>}</div>;
}

export default function ClaimCollectionObservations(props){
 const {ctx,claim,job}=props;
 const key=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,[...ctx.branchIds].sort(),[...ctx.grants].sort(),claim.id,claim.revision,job.id,job.revision]);
 return <ScopedObservations key={key} {...props}/>;
}
function ScopedObservations({api,ctx,claim,job,onFailure}){
 const [records,setRecords]=useState([]),[selected,setSelected]=useState(null),[history,setHistory]=useState([]),[mode,setMode]=useState('list'),[savedId,setSavedId]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[pendingScope,setPendingScope]=useState(null),[recovery,setRecovery]=useState(null),[inspected,setInspected]=useState(false),[acknowledged,setAcknowledged]=useState(false),[recoveryBusy,setRecoveryBusy]=useState(false);
 const epoch=useRef(0),alive=useRef(true);useEffect(()=>()=>{alive.current=false;epoch.current++;},[]);
 const allowed=access(ctx,claim),write=access(ctx,claim,true)&&job.state!=='archived';
 const load=useCallback(async(selectedId=null)=>{
  if(!allowed)return;const token=++epoch.current;setLoading(true);setError('');
  try{
   const current=await api.session();if(!sameReviewScope(current,ctx)||!access(current,claim))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   const [freshClaim,list,detail,markerScope]=await Promise.all([api.claim(claim.id),listAll(api,claim,current),selectedId?api.collectionObservation(selectedId):null,collectionPendingScope(current,claim)]);
   const marker=readCollectionPending(markerScope);
   if(!freshClaim||!same(freshClaim.id,claim.id)||freshClaim.revision!==claim.revision||!same(freshClaim.jobId,job.id)||!same(freshClaim.branchId,job.branchId))fail();
   if(selectedId&&(!detail||!same(detail.id,selectedId)||!verifyCollectionObservation(detail,claim,current)))fail();
   const versions=detail?await historyAll(api,detail,claim,current):[];
   const [final,latestClaim]=await Promise.all([api.session(),api.claim(claim.id)]);if(!sameReviewScope(final,current)||!access(final,claim))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   if(!latestClaim||!same(latestClaim.id,claim.id)||latestClaim.revision!==claim.revision||!same(latestClaim.jobId,job.id)||!same(latestClaim.branchId,job.branchId))fail();
   if(alive.current&&token===epoch.current){setRecords(list);setSelected(detail);setHistory(versions);setPendingScope(markerScope);setRecovery(marker);setInspected(false);setAcknowledged(false);setSavedId(null);setMode(detail?'detail':'list');}
  }catch(e){if(alive.current&&token===epoch.current){setRecords([]);setSelected(null);setHistory([]);setPendingScope(null);setRecovery(null);setError(e.message);onFailure?.(e);}}finally{if(alive.current&&token===epoch.current)setLoading(false);}
 },[allowed,api,claim,ctx,job,onFailure]);
 useEffect(()=>{if(allowed)void load();return()=>{epoch.current++;};},[allowed,load]);
 async function retryRecovery(){
  if(!recovery||!pendingScope||!inspected||recoveryBusy||!write)return;const token=epoch.current;setRecoveryBusy(true);setError('');
  try{
   const current=await api.session();if(!sameReviewScope(current,ctx)||!access(current,claim,true))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   if(JSON.stringify(readCollectionPending(pendingScope))!==JSON.stringify(recovery))throw Error('The saved retry marker changed. Refresh and inspect the observations.');
   let target=null;if(recovery.action==='update'){for(const item of records)if(await collectionPendingTarget(pendingScope,item.id)===recovery.target){target=item;break;}if(!target)throw Error('The prior observation is not available in the current list. Inspect the records before clearing the warning.');}
   const final=await api.session();if(!sameReviewScope(final,current)||!access(final,claim,true))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   if(alive.current&&token===epoch.current){setSelected(target);setMode(target?'edit':'create');}
  }catch(e){if(alive.current&&token===epoch.current){setError(e.message);onFailure?.(e);}}finally{if(alive.current&&token===epoch.current)setRecoveryBusy(false);}
 }
 async function clearRecovery(){
  if(!recovery||!pendingScope||!inspected||!acknowledged||recoveryBusy)return;const token=epoch.current;setRecoveryBusy(true);setError('');
  try{
   const current=await api.session();if(!sameReviewScope(current,ctx)||!access(current,claim))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   const latest=await api.claim(claim.id);if(!latest||!same(latest.id,claim.id)||latest.revision!==claim.revision||!same(latest.jobId,job.id)||!same(latest.branchId,job.branchId))fail();
   const final=await api.session();if(!sameReviewScope(final,current)||!access(final,claim))throw Object.assign(Error('Your workspace access changed. Refresh and try again.'),{status:403});
   if(!alive.current||token!==epoch.current)return;clearCollectionPending(pendingScope,recovery);setRecovery(null);setInspected(false);setAcknowledged(false);
  }catch(e){if(alive.current&&token===epoch.current){setError(e.message);onFailure?.(e);}}finally{if(alive.current&&token===epoch.current)setRecoveryBusy(false);}
 }
 if(!allowed)return null;
 if(mode==='saved')return <section><h3>Observation saved</h3><Notice>Reload the saved observation before continuing. If you leave, inspect this claim’s observations before creating another.</Notice>{error&&<Notice error>{error}</Notice>}<button className="button secondary" disabled={loading} onClick={()=>load(savedId)}>{loading?'Loading…':'Reload saved observation'}</button></section>;
 if((mode==='create'||mode==='edit')&&write&&pendingScope)return <ObservationForm key={selected?.id??claim.id} {...{api,ctx,claim,job,onFailure,pendingScope,recovery}} record={mode==='edit'?selected:null} onSaved={id=>{setSavedId(id);setMode('saved');void load(id);}} onCancel={()=>load()}/>;
 return <section aria-label="Reported collection observations"><div className="section-head"><div><h3>Reported collection observations</h3><p>Record follow-up facts associated with this claim.</p></div><button className="button secondary" disabled={loading} onClick={()=>load(selected?.id??null)}>Refresh observations</button></div>
  <Notice>Staff-reported information only. A reported check, deposit, availability or reconciliation is not verified cash or a bank record. No invoice, receipt or accounting entry is created.</Notice>{error&&<Notice error>{error}</Notice>}
  {ctx.grants.includes('claim-collections:export')&&<CollectionExportButton {...{api,ctx,claim,onFailure}}/>}
  {recovery&&!loading&&<Notice error><p>A prior save may have completed. Inspect the current observations before retrying or clearing this warning. The retry uses the original request key; re-entering different values can produce a conflict.</p><p>This warning is kept only in this browser tab. Closing it, clearing storage or using another device can lose the warning.</p><label><input type="checkbox" checked={inspected} onChange={e=>{setInspected(e.target.checked);setAcknowledged(false);}}/> I have inspected the current observations.</label><div className="protected-actions"><button className="button secondary" disabled={!inspected||!write||recoveryBusy} onClick={retryRecovery}>Retry prior observation save</button></div><label><input type="checkbox" checked={acknowledged} disabled={!inspected} onChange={e=>setAcknowledged(e.target.checked)}/> I understand clearing this warning does not prove the save failed and a new save could duplicate it.</label><div className="protected-actions"><button className="button secondary" disabled={!inspected||!acknowledged||recoveryBusy} onClick={clearRecovery}>Clear unresolved save warning</button></div></Notice>}
  {loading?<Notice>Loading observations…</Notice>:selected?<><button className="text-button" onClick={()=>load()}>Back to observations</button><h4>{selected.data.title}</h4><p>{collectionLabel(collectionCategories,selected.data.category)} · {collectionLabel(collectionStatuses,selected.data.status)} · revision {selected.revision}</p>{selected.sourceStale&&<Notice error>The claim has changed since this observation was recorded. Review the pinned claim details.</Notice>}
   <p>Reported party: {collectionLabel(collectionParties,selected.data.partyRole)}{selected.data.partyName?' · '+selected.data.partyName:''}</p><p>Reported amount: {selected.data.amountCents===null?'Not recorded':'$'+centsToDollars(selected.data.amountCents)} · {collectionLabel(collectionStages,selected.data.fundsStage)}</p><p>Observed: {selected.data.observedDate||'Not recorded'} · Follow-up: {selected.data.followUpDate||'Not recorded'}</p><p>{selected.data.notes||'No notes recorded.'}</p>{write&&!recovery&&<button className="button secondary" onClick={()=>setMode('edit')}>Edit observation</button>}<h4>Retained observation history</h4>{history.length?<ol className="crm-history">{[...history].reverse().map(v=><li key={v.number}><details><summary>Revision {v.number} · {v.action}</summary><p>{v.snapshot.data.title} · {collectionLabel(collectionStatuses,v.snapshot.data.status)}</p></details></li>)}</ol>:<p>No history available.</p>}</>:<>{write&&!recovery&&pendingScope&&<div className="protected-actions"><button className="button primary" onClick={()=>{setSelected(null);setMode('create');}}>New collection observation</button></div>}{records.length?<div className="protected-records">{records.map(r=><article key={r.id}><div><strong>{r.data.title}</strong><p>{collectionLabel(collectionCategories,r.data.category)} · {collectionLabel(collectionStatuses,r.data.status)}</p></div><button className="button secondary" onClick={()=>load(r.id)}>Open observation</button></article>)}</div>:<p>No collection observations recorded for this claim.</p>}</>}
 </section>;
}
