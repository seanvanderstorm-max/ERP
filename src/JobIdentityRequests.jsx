import React,{useEffect,useRef,useState} from 'react';

const Notice=({children,error=false})=><div className={'protected-notice '+(error?'is-error':'')} role={error?'alert':'status'}>{children}</div>;
const can=(ctx,grant)=>ctx?.grants?.includes(grant);
const stateLabel={draft:'Draft',in_review:'Awaiting independent review',reviewed:'Reviewed request',applied:'Applied correction',rejected:'Rejected request',withdrawn:'Withdrawn request'};

export default function JobIdentityRequests({job,ctx,scope,data,api,onFailure,onApplied}){
 const [expanded,setExpanded]=useState(false),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState('');
 const [records,setRecords]=useState(null),[selected,setSelected]=useState(null),[history,setHistory]=useState([]),[creating,setCreating]=useState(false),[reason,setReason]=useState(''),[ack,setAck]=useState(false),[savedId,setSavedId]=useState(null);
 const [target,setTarget]=useState({branchId:job.branchId,customerId:job.customerId,propertyId:job.propertyId});
 const alive=useRef(false),generation=useRef(0),pending=useRef(null),commandBusy=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
 const read=['jobs:read','customers:read','properties:read','job-identity:read'].every(g=>can(ctx,g)),write=can(ctx,'job-identity:write'),review=can(ctx,'job-identity:review'),apply=can(ctx,'job-identity:apply')&&can(ctx,'jobs:update');
 if(!read)return null;
 const customers=data.customers.filter(c=>!c.disabledAt),branches=scope?.branches??[],properties=data.properties.filter(p=>!p.disabledAt&&p.customerId===target.customerId);
 const canChoose=can(ctx,'customers:read')&&can(ctx,'properties:read')&&customers.length>0&&data.properties.length>0&&branches.length>0;
 const blocked=busy||uncertain||!!savedId;
 const branchName=id=>branches.find(b=>b.id===id)?.name??'Branch unavailable';
 const customerName=id=>customers.find(c=>c.id===id)?.displayName??'Customer unavailable';
 const propertyName=id=>{const p=data.properties.find(p=>p.id===id);return p?`${p.addressLine1}, ${p.city}`:'Property unavailable';};
 async function load(id=null){
  const token=++generation.current;setLoading(true);setError('');
  try{
   const [list,detail,versions]=await Promise.all([api.jobIdentityRequests(job.id),id?api.jobIdentityRequest(id):null,id?api.jobIdentityRequestVersions(id):null]);
   if(!Array.isArray(list?.records)||id&&(!detail||detail.jobId!==job.id||!/^([a-f0-9]{64})$/.test(detail.sha256??'')||!Array.isArray(versions?.records)))throw Error('The identity request history could not be verified.');
   if(!alive.current||token!==generation.current)return;
   setRecords(list.records);setSelected(detail);setHistory(versions?.records??[]);setCreating(false);setReason('');setAck(false);setSavedId(null);
  }catch(e){if(alive.current&&token===generation.current){setError(e.message);onFailure(e);}}
  finally{if(alive.current&&token===generation.current)setLoading(false);}
 }
 async function command(action,payload,record=selected){
  if(commandBusy.current)return;commandBusy.current=true;pending.current??={action,payload,record,key:crypto.randomUUID()};setBusy(true);setError('');
  try{
   const p=pending.current,result=await api.jobIdentityRequestCommand(p.action,p.payload,p.key,p.record);
   if(!alive.current)return;
   if(!result?.record?.id)throw Error('The identity request response could not be verified.');
   if(p.action==='apply'){
    if(result.record.id!==p.record.id||result.record.state!=='applied'||result.job?.id!==job.id||!Number.isSafeInteger(result.job.revision))throw Error('The correction result could not be verified. Retry the same action.');
    pending.current=null;setUncertain(false);onApplied(job.id);return;
   }
   pending.current=null;setUncertain(false);setSavedId(result.record.id);await load(result.record.id);
  }catch(e){if(alive.current){setError(e.status===409?'The request or job changed. Refresh the request and review it again.':e.message);setUncertain(!e.status||e.status>=500);if(e.status&&e.status<500)pending.current=null;onFailure(e);}}
  finally{commandBusy.current=false;if(alive.current)setBusy(false);}
 }
 function openCreate(){setSelected(null);setCreating(true);setReason('');setAck(false);setTarget({branchId:job.branchId,customerId:job.customerId,propertyId:job.propertyId});setError('');}
 const changed=target.branchId!==job.branchId||target.customerId!==job.customerId||target.propertyId!==job.propertyId;
 return <details className="protected-identity-review" open={expanded} onToggle={e=>{const open=e.currentTarget.open;setExpanded(open);if(open&&!records&&!uncertain&&!loading)void load();}}>
  <summary>Identity correction requests</summary>
  <p>Prepare and independently review a request. A reviewed request records a decision only. An authorized member may separately apply a reviewed correction after current job details, access and retained records are checked.</p>
  <p>Applying changes the job identity. It does not move documents or financial records, alter branch access, or override retained-record protections.</p>
  {error&&<Notice error>{error}</Notice>}{uncertain&&<Notice>The last result is uncertain. Retry the same request before starting another action. If you leave this page, reopen the job and inspect its request history before creating another request. <button className="button secondary" disabled={busy} onClick={()=>command()}>Retry same identity request</button></Notice>}{savedId&&!loading&&<Notice>The request was saved. Reload its retained result before continuing. <button className="button secondary" disabled={busy} onClick={()=>load(savedId)}>Reload saved identity request</button></Notice>}
  {loading?<Notice>Loading identity requests…</Notice>:!records?<button className="button secondary" disabled={blocked} onClick={()=>load()}>Load identity requests</button>:creating?<form onSubmit={e=>{e.preventDefault();if(!blocked&&changed&&reason.trim())void command('create',{jobId:job.id,jobRevision:job.revision,target,reason:reason.trim()},null);}}>
   <fieldset disabled={blocked}>
    <label>Requested branch<select aria-label="Requested branch" value={target.branchId} onChange={e=>setTarget({...target,branchId:e.target.value})} required><option value="">Choose a branch</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <label>Requested customer<select aria-label="Requested customer" value={target.customerId} onChange={e=>setTarget({...target,customerId:e.target.value,propertyId:''})} required><option value="">Choose a customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select></label>
    <label>Requested property<select aria-label="Requested property" value={target.propertyId} onChange={e=>setTarget({...target,propertyId:e.target.value})} required><option value="">Choose this customer’s property</option>{properties.map(p=><option key={p.id} value={p.id}>{p.addressLine1}, {p.city}</option>)}</select></label>
    <label>Reason for request<textarea aria-label="Reason for identity request" maxLength={2000} required value={reason} onChange={e=>setReason(e.target.value)}/></label>
   </fieldset>
   {!changed&&<p>Select at least one different identity detail.</p>}
   <div className="protected-actions"><button className="button primary" disabled={blocked||!changed||!reason.trim()}>Save request draft</button><button type="button" className="button secondary" disabled={blocked} onClick={()=>{setCreating(false);setReason('');}}>Cancel request</button></div>
  </form>:selected?<>
   <button className="text-button" disabled={blocked} onClick={()=>load()}>Back to identity requests</button>
   <h3>Identity request</h3><p><strong>{stateLabel[selected.state]??selected.state} · v{selected.revision}</strong></p>
   <p>Captured job revision {selected.source?.revision}: {branchName(selected.source?.branchId)} · {customerName(selected.source?.customerId)} · {propertyName(selected.source?.propertyId)}.</p>
   <p>Proposed: {branchName(selected.target?.branchId)} · {customerName(selected.target?.customerId)} · {propertyName(selected.target?.propertyId)}.</p>
   <p>Request reason: {selected.reason}</p>
   <p>{selected.advisory==='retained_dependency'?'Retained records were detected at capture and require separate correction work.':'No retained dependency was detected at capture.'} The result may change and is not a reservation.</p>
   <p>{selected.preparedBy===ctx.subject?'You prepared this request.':'Prepared by another permitted member.'} {selected.reviewedBy?'An independent decision was recorded.':''}</p>
   <p>Exact request hash: <code className="delivery-hash">{selected.sha256}</code></p>
   {(['draft','in_review'].includes(selected.state)||selected.state==='reviewed'&&apply)&&<fieldset disabled={blocked}><label>Action reason<textarea aria-label="Identity request action reason" maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label>{selected.state==='in_review'&&review&&<label className="crm-check"><input type="checkbox" aria-label="Acknowledge identity request hash" checked={ack} onChange={e=>setAck(e.target.checked)}/>I reviewed this exact request hash. This decision does not change job identity or authorize a transfer.</label>}{selected.state==='reviewed'&&apply&&<label className="crm-check"><input type="checkbox" aria-label="Confirm identity correction application" checked={ack} onChange={e=>setAck(e.target.checked)}/>I intend to change this job to the proposed identity and have checked this exact reviewed request hash.</label>}</fieldset>}
   {selected.state==='reviewed'&&selected.advisory==='retained_dependency'&&<Notice>Retained records were detected when the request was captured. This correction cannot be applied while those protections block it.</Notice>}
   <div className="protected-actions">
    {selected.state==='draft'&&write&&<button className="button secondary" disabled={blocked||!reason.trim()} onClick={()=>command('submit',{reason:reason.trim()})}>Submit for independent review</button>}
    {selected.state==='in_review'&&review&&<><button className="button secondary" disabled={blocked||!reason.trim()||!ack||selected.preparedBy===ctx.subject} onClick={()=>command('review',{reason:reason.trim(),sha256:selected.sha256})}>Record independent review</button><button className="button secondary" disabled={blocked||!reason.trim()||selected.preparedBy===ctx.subject} onClick={()=>command('reject',{reason:reason.trim()})}>Reject request</button></>}
    {selected.state==='reviewed'&&apply&&<button className="button primary" disabled={blocked||!reason.trim()||!ack||selected.advisory==='retained_dependency'} onClick={()=>command('apply',{reason:reason.trim(),sha256:selected.sha256})}>Apply reviewed correction</button>}
    {['draft','in_review'].includes(selected.state)&&write&&<button className="button secondary" disabled={blocked||!reason.trim()} onClick={()=>command('withdraw',{reason:reason.trim()})}>Withdraw request</button>}
    <button className="button secondary" disabled={blocked} onClick={()=>load(selected.id)}>Refresh request</button>
   </div>
   <h4>Retained request history</h4>{history.length?history.slice().reverse().map(v=><details key={v.id}><summary>Version {v.number} · {v.action}</summary><p>{v.reason||'No action reason recorded.'}</p></details>):<p>No history available.</p>}
  </>:<>
   <div className="protected-actions">{write&&canChoose&&<button className="button primary" disabled={blocked} onClick={openCreate}>New identity request</button>}<button className="button secondary" disabled={blocked} onClick={()=>load()}>Refresh identity requests</button></div>
   {!canChoose&&write&&<Notice>Customer, property and branch access is required to prepare a request.</Notice>}
   {records.length?records.map(r=><article className="payment-line" key={r.id}><strong>{stateLabel[r.state]??r.state}</strong><p>Version {r.revision}</p><button className="button secondary" disabled={blocked} onClick={()=>load(r.id)}>Open identity request</button></article>):<p>No identity requests for this job.</p>}
  </>}
 </details>;
}
