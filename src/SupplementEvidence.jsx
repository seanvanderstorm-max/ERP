import React,{useCallback,useEffect,useRef,useState} from 'react';

const statuses=[['needed','Needed'],['gathering','Gathering'],['obtained','Reported obtained'],['not_needed','Reported not needed']];
const statusName=value=>statuses.find(([id])=>id===value)?.[1]??'Unknown';
const Notice=({children,error=false})=><div className={'protected-notice '+(error?'is-error':'')} role={error?'alert':'status'}>{children}</div>;
const blank=()=>({title:'',category:'',status:'needed',dueDate:'',notes:''});
const valid=(record,supplement)=>record&&typeof record.id==='string'&&record.supplementId===supplement.id&&record.claimId===supplement.claimId&&record.jobId===supplement.jobId&&record.branchId===supplement.branchId&&record.source?.claimId===supplement.claimId&&record.source?.jobId===supplement.jobId&&record.source?.branchId===supplement.branchId&&record.source?.supplementSnapshot?.id===supplement.id&&Number.isSafeInteger(record.source?.supplementRevision)&&record.source.supplementRevision>0&&Number.isSafeInteger(record.revision)&&record.revision>0&&typeof record.sourceStale==='boolean';
const validSupplement=(record,source)=>record&&record.id===source.id&&record.claimId===source.claimId&&record.jobId===source.jobId&&record.branchId===source.branchId&&Number.isSafeInteger(record.revision)&&record.revision>0;

function EvidenceForm({api,supplement,record,onSaved,onCancel,onFailure}){
 const [value,setValue]=useState(()=>record?{...record.data}:blank()),[baseline,setBaseline]=useState(record),[source,setSource]=useState(supplement),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false),[review,setReview]=useState(null);
 const pending=useRef(null),alive=useRef(true);
 useEffect(()=>()=>{alive.current=false;},[]);
 const set=(key,v)=>setValue(current=>({...current,[key]:v}));
 async function submit(event){
  event.preventDefault();if(busy||conflict)return;setError('');
  pending.current??={key:crypto.randomUUID(),record:baseline,payload:baseline?{data:value}:{supplementId:source.id,supplementRevision:source.revision,data:value}};
  setBusy(true);
  try{const result=await api.saveSupplementEvidence(pending.current.payload,pending.current.key,pending.current.record);if(!alive.current)return;
   const saved=result?.record;if(!valid({...saved,sourceStale:result?.sourceStale},supplement)||saved.revision!==(baseline?baseline.revision+1:1)||baseline&&saved.id!==baseline.id)throw Error('The saved evidence item could not be verified. Retry the same action.');
   pending.current=null;setUncertain(false);onSaved(saved.id);
  }catch(e){if(alive.current){const unknown=!e.status||e.status>=500;setUncertain(unknown);setConflict(e.status===409);setError(e.status===409?'The supplement or evidence item changed. Reload current details and review your entries.':e.message);if(!unknown)pending.current=null;onFailure(e);}}
  finally{if(alive.current)setBusy(false);}
 }
 async function reloadConflict(){
  setBusy(true);setError('');try{
   const [freshSupplement,freshRecord]=await Promise.all([api.supplement(supplement.id),baseline?api.supplementEvidenceItem(baseline.id):null]);
   if(!validSupplement(freshSupplement,supplement)||baseline&&!valid(freshRecord,supplement))throw Error('Current supplement or evidence details could not be verified.');
   if(alive.current){setSource(freshSupplement);setBaseline(freshRecord);setReview({supplement:freshSupplement,record:freshRecord});setConflict(false);}
  }catch(e){if(alive.current){setError(e.message);onFailure(e);}}finally{if(alive.current)setBusy(false);}
 }
 return <section className="card padded protected-form"><h4>{record?'Edit evidence item':'New evidence item'}</h4><Notice>Record staff observations only. This checklist does not upload documents, notify an insurer, confirm coverage or approval, or create an accounting entry.</Notice>
  {error&&<Notice error>{error}</Notice>}{uncertain&&<Notice>The save may have completed. Retry the same action before changing anything. If you leave, inspect this supplement’s evidence before creating another item.</Notice>}
  {review&&<Notice>Current supplement: {review.supplement.data.title} · revision {review.supplement.revision}.{review.record?` Current item: ${review.record.data.title} · ${statusName(review.record.data.status)} · revision ${review.record.revision}.`:''} Your entered values remain below; review them before saving.</Notice>}
  <form onSubmit={submit}><fieldset disabled={busy||uncertain||conflict}>
   <label><span className="protected-label">Evidence item title</span><input aria-label="Evidence item title" required maxLength={200} value={value.title} onChange={e=>set('title',e.target.value)}/></label>
   <label><span className="protected-label">Evidence category</span><input aria-label="Evidence category" maxLength={120} value={value.category} onChange={e=>set('category',e.target.value)}/></label>
   <label><span className="protected-label">Observed evidence status</span><select aria-label="Observed evidence status" value={value.status} onChange={e=>set('status',e.target.value)}>{statuses.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <label><span className="protected-label">Follow-up date (optional)</span><input aria-label="Evidence follow-up date" type="date" value={value.dueDate} onChange={e=>set('dueDate',e.target.value)}/></label>
   <label><span className="protected-label">Evidence notes</span><textarea aria-label="Evidence notes" maxLength={4000} value={value.notes} onChange={e=>set('notes',e.target.value)}/><small>Do not enter policy numbers, Social Security numbers, banking details or medical information.</small></label>
  </fieldset><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry same evidence save':'Save evidence item'}</button>{conflict?<button type="button" className="button secondary" disabled={busy} onClick={reloadConflict}>Reload evidence details</button>:<button type="button" className="button secondary" disabled={busy||uncertain} onClick={onCancel}>Cancel</button>}</div></form>
 </section>;
}

export default function SupplementEvidence({api,ctx,job,supplement,onFailure,initialEvidenceId=null,onEvidenceSaved}){
 const [records,setRecords]=useState([]),[selected,setSelected]=useState(null),[history,setHistory]=useState([]),[mode,setMode]=useState('list'),[savedId,setSavedId]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const alive=useRef(true),epoch=useRef(0),write=ctx.grants.includes('supplements:write')&&job.state!=='archived';
 useEffect(()=>()=>{alive.current=false;epoch.current++;},[]);
 const load=useCallback(async(selectedId=null)=>{
  const token=++epoch.current;setLoading(true);setError('');
  try{const [list,detail,versions]=await Promise.all([api.supplementEvidence(supplement.id),selectedId?api.supplementEvidenceItem(selectedId):null,selectedId?api.supplementEvidenceVersions(selectedId):[]]);
   if(!Array.isArray(list)||list.some(r=>!valid(r,supplement))||selectedId&&(!valid(detail,supplement)||detail.id!==selectedId||!Array.isArray(versions)||versions.some(v=>v.snapshot?.id!==selectedId||v.snapshot?.supplementId!==supplement.id||v.snapshot?.jobId!==supplement.jobId)))throw Error('The evidence details could not be verified.');
   if(alive.current&&token===epoch.current){setRecords(list);setSelected(detail);setHistory(versions);setSavedId(null);setMode(selectedId?'detail':'list');}
  }catch(e){if(alive.current&&token===epoch.current){setRecords([]);setSelected(null);setHistory([]);setError(e.message);onFailure(e);}}finally{if(alive.current&&token===epoch.current)setLoading(false);}
 },[api,supplement,onFailure]);
 useEffect(()=>{void load(initialEvidenceId);return()=>{epoch.current++;};},[load,initialEvidenceId]);
 if(mode==='saved')return <section><h4>Evidence item saved</h4><Notice>Reload the saved item before continuing. If you leave, inspect this supplement’s evidence before creating another.</Notice>{error&&<Notice error>{error}</Notice>}<button className="button secondary" disabled={loading} onClick={()=>load(savedId)}>{loading?'Loading…':'Reload saved evidence item'}</button></section>;
 if(mode==='create'||mode==='edit')return <EvidenceForm key={selected?.id??supplement.id} {...{api,supplement,onFailure}} record={mode==='edit'?selected:null} onSaved={id=>{onEvidenceSaved?.();setSavedId(id);setMode('saved');void load(id);}} onCancel={()=>load(selected?.id??null)}/>;
 return <section><div className="section-head"><div><h4>Evidence checklist</h4><p>Track evidence staff say is needed or obtained for this supplement.</p></div><button className="button secondary" disabled={loading} onClick={()=>load(selected?.id??null)}>Refresh evidence</button></div>
  <Notice>Manual observations only. This checklist does not upload documents, confirm insurer receipt or approval, or post to accounting.</Notice>{error&&<Notice error>{error}</Notice>}
  {loading?<Notice>Loading evidence…</Notice>:selected?<><button className="text-button" onClick={()=>load()}>Back to evidence items</button><h4>{selected.data.title}</h4><p>{statusName(selected.data.status)} · revision {selected.revision}</p>{selected.sourceStale&&<Notice error>The linked supplement has changed since this item was created. Review its original source before relying on this item.</Notice>}<p>Linked supplement revision {selected.source.supplementRevision} · {selected.source.supplementSnapshot?.data?.title}</p><p>Category: {selected.data.category||'Not recorded'} · Follow-up date: {selected.data.dueDate||'Not recorded'}</p><p>{selected.data.notes||'No notes recorded.'}</p>{write&&<button className="button secondary" onClick={()=>setMode('edit')}>Edit evidence item</button>}<h4>Retained evidence history</h4>{history.length?<ol className="crm-history">{[...history].reverse().map(v=><li key={v.id}><details><summary>Evidence revision {v.number}</summary><p>{v.snapshot?.data?.title} · {statusName(v.snapshot?.data?.status)}</p><p>{v.snapshot?.data?.notes||'No notes recorded.'}</p></details></li>)}</ol>:<p>No history available.</p>}</>:<>{write&&<div className="protected-actions"><button className="button primary" onClick={()=>setMode('create')}>New evidence item</button></div>}{records.length?<div className="protected-records">{records.map(r=><article key={r.id}><div><strong>{r.data.title}</strong><p>{statusName(r.data.status)} · follow-up {r.data.dueDate||'Not recorded'} · revision {r.revision}</p>{r.sourceStale&&<p>Linked supplement changed — review source</p>}</div><button className="button secondary" onClick={()=>load(r.id)}>Open evidence item</button></article>)}</div>:<p>No evidence items recorded for this supplement.</p>}</>}
 </section>;
}
