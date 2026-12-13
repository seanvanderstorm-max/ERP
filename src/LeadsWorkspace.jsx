import React,{useState,useRef,useEffect,useCallback} from 'react';
import {Plus,ArrowLeft,TrendingUp,CalendarClock,RefreshCw} from 'lucide-react';
import LeadResponseReconciliation from './LeadResponseReconciliation.jsx';
import LeadCallbackHandoff from './LeadCallbackHandoff.jsx';
import {leadResponseSummary} from './lib/lead-response.mjs';
import {leadIntakeOptions} from './lib/lead-intake.mjs';
const can=(ctx,g)=>ctx.grants.includes(g);
const Notice=({children})=><div className="protected-notice" role="status">{children}</div>;
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const fieldLabels={title:'Title',source:'Source',ownerId:'Owner',pendingCallbackOwnerId:'Pending callback recipient',stageCode:'Stage',qualificationNote:'Qualification',lossReason:'Loss reason',nextAction:'Next action',dueDate:'Follow-up date'};

function LeadForm({record,data,scope,stages,owners,api,onSaved,onCancel,onFailure,intake,RecordForm,onRecord,ctx}){
 const [values,setValues]=useState(()=>record?{title:record.title,source:record.source,ownerId:record.ownerId,stageCode:record.stageCode,qualificationNote:record.qualificationNote,lossReason:record.lossReason,nextAction:record.nextAction,dueDate:record.dueDate??''}:{title:'',source:'',customerId:data.customers[0]?.id??'',propertyId:'',branchId:scope.branches[0]?.id??'',ownerId:'',stageCode:'new',qualificationNote:'',lossReason:'',nextAction:'',dueDate:''});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false),[duplicates,setDuplicates]=useState([]),[duplicate,setDuplicate]=useState(''),[reopen,setReopen]=useState(false);
 const [relatedForm,setRelatedForm]=useState('');
 const pending=useRef(),live=useRef(true),heading=useRef();useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 useEffect(()=>{if(!relatedForm)heading.current?.focus();},[relatedForm]);
 const branch=record?.branchId??values.branchId,allowedOwners=owners.filter(o=>o.branchIds.includes(branch));
 const change=(k,v)=>{setValues(p=>({...p,[k]:v,...(k==='customerId'?{propertyId:''}:{}),...(k==='branchId'?{ownerId:''}:{})}));setDuplicate('');setDuplicates([]);};
 const field=(name,label,options={})=><label><span className="protected-label">{label}</span><input name={name} value={values[name]} onChange={e=>change(name,e.target.value)} {...options}/></label>;
 const select=(name,label,items)=><label><span className="protected-label">{label}</span><select aria-label={label} value={values[name]} onChange={e=>change(name,e.target.value)} required><option value="">Choose {label.toLowerCase()}</option>{items.map(i=><option key={i.id} value={i.id}>{i.label}</option>)}</select></label>;
 async function submit(e){e.preventDefault();setBusy(true);setError('');
  try{
   if(!pending.current){
    const payload={...values,dueDate:values.dueDate||null,...(reopen?{reopen:true}:{})};
    if(!record){const possible=await api.leadDuplicates(payload);if(!live.current)return;setDuplicates(possible);if(possible.length&&!possible.some(d=>d.id===duplicate)){setError('Review the matching open leads below, then choose the one you reviewed.');return;}if(duplicate)payload.duplicateOfId=duplicate;}
    pending.current={payload,key:crypto.randomUUID()};
   }
   await api.saveLead(pending.current.payload,pending.current.key,record);if(live.current){pending.current=null;onSaved();}
  }catch(err){if(live.current){setError(err.message);setUncertain(err.status>=500);setConflict(err.status===409&&err.code!=='DUPLICATE_REVIEW_REQUIRED');if(err.status<500)pending.current=null;if(err.code==='DUPLICATE_REVIEW_REQUIRED'){setDuplicate('');try{const matches=await api.leadDuplicates(values);if(live.current)setDuplicates(matches);}catch(reviewError){if(live.current){setError(reviewError.message);onFailure(reviewError);}}}onFailure(err);}}
  finally{if(live.current)setBusy(false);}
 }
 const currentCustomer=data.customers.find(c=>c.id===values.customerId);
 if(!record&&relatedForm){
  function saved(_,item){
   onRecord(relatedForm,item);
   change(relatedForm==='customers'?'customerId':'propertyId',item.id);
   setRelatedForm('');
  }
  return <RecordForm key={relatedForm} type={relatedForm} scope={scope} data={{customers:currentCustomer?[currentCustomer]:[]}}
    setup={{ctx}} api={api} onSaved={saved} onCancel={()=>setRelatedForm('')} onFailure={onFailure}/>;
 }
 return <section className="card padded protected-form"><div className="section-head"><h2 ref={heading} tabIndex={-1}>{record?'Lead details':'New lead'}</h2>{record&&<span className="badge">Revision {record.revision}</span>}</div>
  {record&&<p>{data.customers.find(c=>c.id===record.customerId)?.displayName??'Linked customer'} · {data.properties.find(p=>p.id===record.propertyId)?.addressLine1??'Linked property'} · {scope.branches.find(b=>b.id===record.branchId)?.name??'Assigned branch'}</p>}
  {error&&<div role="alert" className="protected-notice is-error">{error}{uncertain&&' The save may have completed. Retry the same save to confirm.'}</div>}
  <form onSubmit={submit}><fieldset disabled={busy||uncertain||conflict}>
   {field('title','Lead title',{required:true,maxLength:200})}
   {!record&&<><div className="protected-form-row">{select('customerId','Customer',data.customers.map(c=>({id:c.id,label:c.displayName})))}{select('propertyId','Property',data.properties.filter(p=>p.customerId===values.customerId).map(p=>({id:p.id,label:`${p.addressLine1}, ${p.city}`})))}</div>{select('branchId','Branch',scope.branches.map(b=>({id:b.id,label:b.name})))}</>}
   {!record&&<div className="protected-actions">
    {intake.addCustomer&&<button type="button" className="button secondary" onClick={()=>setRelatedForm('customers')}>Add customer for this lead</button>}
    {intake.addProperty&&currentCustomer&&<button type="button" className="button secondary" onClick={()=>setRelatedForm('properties')}>Add property for this lead</button>}
   </div>}
   <div className="protected-form-row">{field('source','Lead source',{required:true,maxLength:100,placeholder:'Referral, website, storm response…'})}{select('ownerId','Lead owner',allowedOwners)}</div>
   <label><span className="protected-label">Stage</span><select aria-label="Stage" required value={values.stageCode} onChange={e=>change('stageCode',e.target.value)}>{stages.map(s=><option key={s.code} value={s.code} disabled={!s.enabled}>{s.label}{!s.enabled?' (disabled)':''}</option>)}</select></label>
   <label><span className="protected-label">Qualification note</span><textarea value={values.qualificationNote} onChange={e=>change('qualificationNote',e.target.value)} maxLength={4000} required={['qualified','won'].includes(values.stageCode)}/></label>
   {field('lossReason','Loss reason',{maxLength:2000,required:values.stageCode==='lost'})}
   <div className="protected-form-row">{field('nextAction','Next action',{maxLength:500})}{field('dueDate','Follow-up date',{type:'date',min:'2000-01-01',max:'2099-12-31'})}</div>
   {['won','lost'].includes(values.stageCode)&&<Notice>Clear the next action and date before closing. Won records a sales disposition; it does not create a job or post accounting entries.</Notice>}
   {record&&['won','lost'].includes(record.stageCode)&&<label className="crm-check"><input type="checkbox" checked={reopen} onChange={e=>setReopen(e.target.checked)}/>I reviewed this closed lead and intend to reopen it in an open stage.</label>}
   {duplicates.length>0&&<div className="crm-duplicates"><h3>Possible duplicates</h3><p>These open leads use this customer, property and branch. Saving creates a separate lead and retains your review in history.</p>{duplicates.map(d=><label className="crm-check" key={d.id}><input type="radio" name="duplicateReview" value={d.id} checked={duplicate===d.id} onChange={()=>setDuplicate(d.id)}/>{d.title} · {stages.find(s=>s.code===d.stageCode)?.label??d.stageCode}</label>)}</div>}
  </fieldset><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry lead save':'Save lead'}</button>{conflict?<button className="button secondary" type="button" onClick={onSaved}>Refresh and review lead</button>:<button className="button secondary" type="button" disabled={busy||uncertain} onClick={onCancel}>Cancel</button>}</div></form>
 </section>;
}
const contactChannels={phone:'Phone',email:'Email',text:'Text message',in_person:'In person'};
function Activity({record,history,api,onSaved,onFailure,editable,stages,owners}){
 const [entry,setEntry]=useState('note'),[channel,setChannel]=useState('phone');
 const [activityId,setActivityId]=useState('');
 const corrected=new Set(history.map(row=>row.correctsContactId).filter(Boolean));
 const contacts=history.filter(row=>row.contactOutcome&&!corrected.has(row.id));
 const closed=['won','lost'].includes(record.stageCode),correction=entry==='correction',contact=entry==='attempted'||entry==='connected';
 const [note,setNote]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false);const pending=useRef(),live=useRef(true);useEffect(()=>()=>{live.current=false;},[]);
 async function submit(e){e.preventDefault();setBusy(true);setError('');pending.current??={note,channel,entry,activityId,key:crypto.randomUUID()};try{const command=pending.current;
 if(command.entry==='note')await api.leadNote(record,command.note,command.key);
 else if(command.entry==='correction')await api.correctLeadContact(record,{activityId:command.activityId,note:command.note},command.key);
 else await api.leadContact(record,{channel:command.channel,outcome:command.entry,note:command.note},command.key);if(live.current)onSaved();}catch(err){if(live.current){setError(err.message);setUncertain(err.status>=500);setConflict(err.status===409);if(err.status<500)pending.current=null;onFailure(err);}}finally{if(live.current)setBusy(false);}}
 const display=(key,value)=>!value?'—':key==='stageCode'?stages.find(s=>s.code===value)?.label??value:(key==='ownerId'||key==='pendingCallbackOwnerId')?owners.find(o=>o.id===value)?.label??'Former owner':value;
 return <section className="card padded"><h2>Activity history</h2><p>Changes and notes are retained with each revision.</p>{error&&<div role="alert" className="protected-notice is-error">{error}</div>}{editable&&<form onSubmit={submit}>
 {(!closed||contacts.length>0)&&<label>Activity type<select aria-label="Activity type" value={entry} disabled={busy||uncertain||conflict} onChange={e=>setEntry(e.target.value)}><option value="note">General note</option>{!closed&&<><option value="attempted">Contact attempt</option><option value="connected">Two-way conversation</option></>}{contacts.length>0&&<option value="correction">Correct a logged contact</option>}</select></label>}
 {correction&&<label>Contact to correct<select aria-label="Contact to correct" required value={activityId} disabled={busy||uncertain||conflict} onChange={e=>setActivityId(e.target.value)}><option value="">Select a contact</option>{contacts.map(row=><option key={row.id} value={row.id}>{contactChannels[row.contactChannel]} · {row.contactOutcome} · {new Date(row.createdAt).toLocaleString()} · revision {row.afterSnapshot.revision}</option>)}</select></label>}
 {contact&&<label>Contact channel<select aria-label="Contact channel" value={channel} disabled={busy||uncertain||conflict} onChange={e=>setChannel(e.target.value)}>{Object.entries(contactChannels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
 <label><span className="protected-label">{correction?'Correction reason':'Activity note'}</span><textarea required={!contact} maxLength={4000} value={note} disabled={busy||uncertain||conflict} onChange={e=>setNote(e.target.value)}/></label><div className="protected-actions"><button className="button primary" disabled={busy||conflict}>{uncertain?'Retry activity':correction?'Save contact correction':entry==='connected'?'Record conversation':contact?'Record contact attempt':'Add note'}</button>{conflict&&<button type="button" className="button secondary" onClick={onSaved}>Refresh and review lead</button>}</div></form>}<ol className="crm-history">{[...history].reverse().map(a=><li key={a.id}><div><strong>{a.correctsContactId?'Contact corrected':a.contactOutcome==='connected'?'Conversation by '+contactChannels[a.contactChannel]:a.contactOutcome==='attempted'?'Contact attempted by '+contactChannels[a.contactChannel]:a.action==='note'?'Note added':a.action==='create'?'Lead created':'Lead updated'}{corrected.has(a.id)&&' (corrected)'}</strong><span className="badge">Revision {a.afterSnapshot.revision}</span></div><small>{new Date(a.createdAt).toLocaleString()} · {owners.find(o=>o.id===a.actor)?.label??'Workspace member'}</small>{a.note&&<p>{a.note}</p>}{a.beforeSnapshot&&a.action==='update'&&<p>{Object.keys(fieldLabels).filter(k=>JSON.stringify(a.beforeSnapshot[k])!==JSON.stringify(a.afterSnapshot[k])).map(k=>`${fieldLabels[k]}: ${display(k,a.beforeSnapshot[k])} → ${display(k,a.afterSnapshot[k])}`).join(' · ')}</p>}</li>)}</ol></section>;
}
function StageSettings({stages,api,onSaved,onFailure}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false);const pending=useRef(),live=useRef(true);useEffect(()=>()=>{live.current=false;},[]);
 async function submit(e,s){e.preventDefault();setBusy(true);setError('');if(!pending.current){const f=new FormData(e.currentTarget);pending.current={stage:s,payload:{label:String(f.get('label')),position:Number(f.get('position')),enabled:f.get('enabled')==='on'},key:crypto.randomUUID()};}try{const p=pending.current;await api.saveLeadStage(p.stage,p.payload,p.key);if(live.current)onSaved();}catch(err){if(live.current){setError(err.message);setUncertain(err.status>=500);setConflict(err.status===409);if(err.status<500)pending.current=null;onFailure(err);}}finally{if(live.current)setBusy(false);}}
 return <section className="card padded"><h2>Pipeline stages</h2><p>Change labels, order and availability. Stage meanings stay fixed; disabled stages remain in existing history.</p>{error&&<div role="alert" className="protected-notice is-error">{error}</div>}{uncertain?<button className="button primary" disabled={busy} onClick={e=>submit(e,pending.current.stage)}>Retry stage save</button>:stages.map(s=><form key={s.code} onSubmit={e=>submit(e,s)} className="crm-stage-form"><fieldset disabled={busy||conflict}><strong>{s.code}</strong><label><span className="protected-label">{s.code} label</span><input name="label" required maxLength={80} defaultValue={s.label}/></label><label><span className="protected-label">{s.code} order</span><input name="position" type="number" min="0" max="1000" required defaultValue={s.position}/></label><label className="crm-check"><input name="enabled" type="checkbox" defaultChecked={s.enabled}/>Enabled</label><button className="button secondary">Save {s.code} stage</button></fieldset></form>)}{conflict&&<button className="button secondary" onClick={onSaved}>Refresh stage settings</button>}</section>;
}
export default function LeadsWorkspace({api,ctx,scope,data,onFailure,initialLeadId=null,RecordForm,onRecord}){
 const [records,setRecords]=useState([]),[stages,setStages]=useState([]),[owners,setOwners]=useState([]),[selected,setSelected]=useState(null),[history,setHistory]=useState([]),[mode,setMode]=useState(initialLeadId?'detail':'list'),[status,setStatus]=useState('loading'),[error,setError]=useState(''),[search,setSearch]=useState(''),[stage,setStage]=useState(''),[followup,setFollowup]=useState(''),[version,setVersion]=useState(0);
 const epoch=useRef(0),target=useRef(initialLeadId);
 const load=useCallback(async()=>{const n=++epoch.current;setStatus('loading');setError('');setSelected(null);setHistory([]);setRecords([]);try{const [r,s,o]=await Promise.all([api.leads(),api.leadStages(),api.leadOwners()]);let lead=null,h=[];if(target.current){lead=await api.lead(target.current);h=await api.leadActivities(target.current);}if(n!==epoch.current)return;setRecords(r);setStages(s);setOwners(o);setSelected(lead);setHistory(h);setVersion(v=>v+1);setStatus('ready');}catch(err){if(n===epoch.current){setError(err.message);setStatus('error');onFailure(err);}}},[api,onFailure]);
 useEffect(()=>{if(can(ctx,'leads:read'))void load();return()=>{epoch.current++;};},[load,ctx]);
 if(!can(ctx,'leads:read'))return <Notice>This session does not permit lead access.</Notice>;
 if(status==='loading')return <Notice>Loading leads and pipeline…</Notice>;
 if(status==='error')return <section className="card padded"><div role="alert">{error}</div><button className="button secondary" onClick={load}>Retry leads</button></section>;
 const open=id=>{target.current=id;setMode(id?'detail':'list');void load();};
 const saved=()=>{if(mode==='create'){target.current=null;setMode('list');}void load();};
 const activeOwners=new Map(owners.map(owner=>[owner.id,owner]));
 const needsOwner=r=>!activeOwners.get(r.ownerId)?.branchIds.includes(r.branchId);
 const asOf=today();
 const matchesFollowup=r=>{
   if(!followup)return true;
   if(r.stageCode==='won'||r.stageCode==='lost')return false;
   if(followup==='coverage')return needsOwner(r);
   if(followup==='mine')return r.ownerId===ctx.subject&&!!r.nextAction&&!!r.dueDate&&r.dueDate<=asOf;
   if(followup==='offered')return r.pendingCallbackOwnerId===ctx.subject;
   if(followup==='uncontacted')return !r.firstRecordedContactAt;
   if(followup==='overdue')return r.dueDate&&r.dueDate<asOf;
   if(followup==='today')return r.dueDate===asOf;
   return !r.nextAction;
 };
 const filtered=records.filter(r=>(!stage||r.stageCode===stage)&&(!search||[r.title,r.source,data.customers.find(c=>c.id===r.customerId)?.displayName,data.properties.find(p=>p.id===r.propertyId)?.addressLine1].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase()))&&matchesFollowup(r));
 if(followup==='mine')filtered.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id));
 const intake=leadIntakeOptions(ctx,scope,data,owners);
 if(mode==='create')return <LeadForm key={'new-'+version} data={{customers:intake.customers,properties:intake.properties}} scope={{branches:intake.branches}}
   {...{stages,owners,api,onFailure,intake,RecordForm,onRecord,ctx}} onSaved={saved} onCancel={()=>setMode('list')}/>;
 if(mode==='settings')return <><button className="text-button" onClick={()=>setMode('list')}><ArrowLeft size={16}/>Back to leads</button><StageSettings key={version} {...{stages,api,onFailure}} onSaved={saved}/></>;
 if(selected)return <><button className="text-button" onClick={()=>open(null)}><ArrowLeft size={16}/>Back to leads</button><div className="crm-detail"><div>{can(ctx,'leads:update')?<LeadForm key={selected.id+'-'+selected.revision} record={selected} {...{data,scope,stages,owners,api,onFailure}} onSaved={saved} onCancel={()=>open(null)}/>:<section className="card padded"><h2>{selected.title}</h2><p>{selected.source} · {stages.find(s=>s.code===selected.stageCode)?.label}</p><p>{selected.nextAction} {selected.dueDate}</p><p>{selected.qualificationNote}</p><p>{selected.lossReason}</p></section>}<LeadCallbackHandoff key={'callback-'+selected.id+'-'+selected.revision} record={selected} {...{owners,ctx,api,onFailure}} onSaved={saved}/></div><Activity key={selected.id+'-'+selected.revision} record={selected} {...{history,api,onFailure,stages,owners}} editable={can(ctx,'leads:update')} onSaved={saved}/></div></>;
 const response=leadResponseSummary(filtered);
 return <><details className="card padded"><summary>First-response report</summary>
 <p>Time from lead creation to the first logged contact attempt or conversation. The report uses the current list filters.</p>
 <dl><dt>Median time to first logged contact</dt><dd>{response.medianMinutes===null?'No measured leads':response.medianMinutes>0&&response.medianMinutes<1?'Under 1 minute':new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(response.medianMinutes)+' minutes'}</dd>
 <dt>Leads measured / selected</dt><dd>{response.measured} / {response.total}</dd>
 <dt>No logged contact</dt><dd>{response.missing}</dd>
 {response.invalid>0&&<><dt>Timing needs review</dt><dd>{response.invalid}</dd></>}</dl><LeadResponseReconciliation {...{api,onFailure}} onOpen={open}/></details><div className="crm-summary">{stages.map(s=><button className={`card padded ${stage===s.code?'is-selected':''}`} key={s.code} onClick={()=>setStage(stage===s.code?'':s.code)}><span>{s.label}</span><strong>{records.filter(r=>r.stageCode===s.code).length}</strong></button>)}</div><section className="card padded"><div className="section-head"><div><h2>Sales pipeline</h2><p>Every inquiry, next step and decision in one place.</p></div><div className="protected-actions">{can(ctx,'leads:configure')&&<button className="button secondary" onClick={()=>setMode('settings')}>Configure stages</button>}<button className="button secondary" onClick={load}><RefreshCw size={15}/>Refresh leads</button>{can(ctx,'leads:create')&&<button className="button primary" disabled={Boolean(intake.blocked)} onClick={()=>setMode('create')}><Plus size={16}/>New lead</button>}</div></div>
 <div className="crm-filters"><label><span className="protected-label">Search leads</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, customer, address or source"/></label><label><span className="protected-label">Filter stage</span><select aria-label="Filter stage" value={stage} onChange={e=>setStage(e.target.value)}><option value="">All stages</option>{stages.map(s=><option key={s.code} value={s.code}>{s.label}</option>)}</select></label><label><span className="protected-label">Follow-ups</span><select aria-label="Follow-ups" value={followup} onChange={e=>setFollowup(e.target.value)}><option value="">All follow-ups</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="coverage">Open leads needing an active branch owner</option><option value="mine">My due callbacks</option><option value="offered">Callback handoffs for me</option><option value="uncontacted">Open leads without a logged contact</option><option value="missing">Open leads without a next action</option></select></label></div>
 {can(ctx,'leads:create')&&intake.blocked&&<Notice>{intake.blocked}</Notice>}
 {!filtered.length?<div className="protected-empty"><TrendingUp/><h3>{records.length?'No matching leads':'No leads yet'}</h3><p>{records.length?'Adjust the search and filters.':'Capture an inquiry to start tracking its next step.'}</p></div>:<div className="protected-records">{filtered.map(r=><article key={r.id}><div><strong>{r.title}</strong>{!['won','lost'].includes(r.stageCode)&&needsOwner(r)&&<p>Choose an active owner in this branch.</p>}<p>{data.customers.find(c=>c.id===r.customerId)?.displayName??'Customer'} · {r.source} · {owners.find(o=>o.id===r.ownerId)?.label??'Former owner'}</p>{r.nextAction&&<small className={r.dueDate&&r.dueDate<today()?'crm-overdue':''}><CalendarClock size={13}/> {r.nextAction}{r.dueDate?' · '+r.dueDate:''}</small>}</div><span className={'badge '+(r.stageCode==='won'?'green':r.stageCode==='lost'?'orange':'')}>{stages.find(s=>s.code===r.stageCode)?.label??r.stageCode}</span><button className="button secondary" onClick={()=>open(r.id)}>Open lead</button></article>)}</div>}</section></>;
}

