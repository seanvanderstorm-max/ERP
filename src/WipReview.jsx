import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {dollarsToCents,centsToDollars} from './lib/supplement-format.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export function displayWipResult(value,fields){
  return <dl>{fields.map(([key,label,money])=>value[key]!==undefined&&<React.Fragment key={key}><dt>{label}</dt>
    <dd>{money?signedDollars(value[key]):String(value[key])}</dd></React.Fragment>)}</dl>;
}
function eventSummary(e,stage){
  return <article><h4>{stage.title} · revision {e.revision}</h4><p>{e.state.replace('_',' ')} · through {e.cutoff}</p>
    {stage.result(e.result)}<p>Evidence: {e.proof.filename}, version {e.proof.number}</p><p>{e.notes}</p></article>;
}
function WipReviewPanel({api,ctx,record,stage}){
  const [state,setState]=useState(null),[files,setFiles]=useState([]),[opened,setOpened]=useState(false);
  const [form,setForm]=useState({}),[cutoff,setCutoff]=useState(''),[proof,setProof]=useState(''),[notes,setNotes]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[history,setHistory]=useState(null);
  const controller=useRef(null),pending=useRef(null),inFlight=useRef(false);
  const scope=JSON.stringify([ctx.subject,ctx.entityId,ctx.tenantId,record.id,ctx.branchIds,ctx.grants]);
  useEffect(()=>()=>{controller.current?.abort();pending.current=null;},[scope,api]);
  const path='/v1/contracts/'+encodeURIComponent(record.id)+'/commercial-wip/'+stage.kind;
  const has=s=>ctx.grants.includes('finance:'+s);
  const write=has('write'),latest=state?.latest;
  const scopeAllowed=has('read')&&has('entity')&&ctx.grants.includes('commercial-schedules:read')&&(!stage.grant||ctx.grants.includes(stage.grant));
  if(!scopeAllowed)return null;
  async function session(signal){
    const r=await api.request('/auth/session',{signal});
    if(!sameReviewScope(ctx,r.context)||!r.csrfToken)throw Error('Your workspace changed. Reopen the contract.');
    return r.csrfToken;
  }
  async function load(signal){
    const r=await api.request(path,{signal});
    if(r.basis?.contractId!==record.id||r.basis.jobId!==record.jobId||r.financialEffect!=='none')throw Error('The WIP source changed. Reopen the contract.');
    let options=[];
    if(write&&r.active){
      const docs=await api.documents(record.jobId);
      for(const d of docs){
        const versions=await api.versions(record.jobId,d.id);
        const v=versions.find(x=>x.number===d.revision&&x.scanState==='clean');
        if(v)options.push({documentId:d.id,versionId:v.id,label:v.filename+' · version '+v.number});
      }
    }
    if(signal.aborted)return;
    const e=r.latest,draft=e?.state==='draft'||e?.state==='returned';
    const initial=Object.fromEntries(stage.fields.map(f=>{
      let value=draft?e.input[f.key]:undefined;
      if(value!=null&&f.money)value=centsToDollars(value);
      return [f.key,value??f.initial??''];
    }));
    setState(r);setFiles(options);setForm(initial);setNotes('');setProof(draft?e.proof.versionId:'');
    setCutoff(draft?e.cutoff:'');setHistory(null);
  }
  async function run(task){
    if(inFlight.current)return;
    inFlight.current=true; const ctrl=new AbortController();controller.current=ctrl;setBusy(true);setError('');
    try{await task(ctrl.signal);}catch(e){if(!ctrl.signal.aborted)setError(e.message||'The WIP request failed');}
    finally{inFlight.current=false;if(!ctrl.signal.aborted)setBusy(false);}
  }
  function refresh(){return run(async signal=>{await session(signal);await load(signal);if(!signal.aborted)setOpened(true);});}
  async function send(cmd,signal){
    const token=await session(signal);
    try{await api.request(path,{method:'POST',body:cmd.body,headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':cmd.key},signal});}
    catch(e){
      if(!signal.aborted&&(!e.status||e.status>=500)){setUncertain(true);}
      else{pending.current=null;setUncertain(false);}
      throw e;
    }
    if(signal.aborted)return;
    pending.current=null;setUncertain(false);await load(signal);
  }
  function save(action){return run(async signal=>{
    const body={action,expectedRevision:state.revision,expectedSha256:latest?.sha256??null,basisSha256:state.basisSha256,notes:notes.trim()};
    if(action==='prepare'){
      const selected=files.find(d=>d.versionId===proof);
      if(!selected)throw Error('Select a current clean document from this job.');
      body.cutoff=cutoff;body.evidence={documentId:selected.documentId,versionId:selected.versionId};
      body.input={...stage.constants};
      for(const f of stage.fields)body.input[f.key]=f.money?dollarsToCents(form[f.key]||'0'):form[f.key];
    }
    pending.current={body:JSON.stringify(body),key:crypto.randomUUID()};
    await send(pending.current,signal);
  });}
  function more(){return run(async signal=>{
    const r=await api.request(path+'/history'+(history?.nextBefore?'?before='+history.nextBefore:''),{signal});
    if(!signal.aborted)setHistory({items:[...(history?.items??[]),...r.items],nextBefore:r.nextBefore});
  });}
  const prepare=write&&state?.active&&latest?.state!=='in_review';
  const review=has('review')&&latest?.state==='in_review'&&latest.actor!==ctx.subject&&latest.preparedBy!==ctx.subject;
  const dirty=latest?.state==='draft'&&(cutoff!==latest.cutoff||proof!==latest.proof.versionId||stage.fields.some(f=>{
    try{return (f.money?dollarsToCents(form[f.key]??''):form[f.key])!==latest.input[f.key];}
    catch{return true;}
  }));
  return <section className="card padded protected-form" aria-label={stage.title}><h3>{stage.title}</h3>
    <button type="button" className="button secondary" disabled={busy||uncertain} onClick={refresh}>{opened?'Refresh '+stage.title:'Open '+stage.title}</button>
    {error&&<p role="alert">{error}</p>}{uncertain&&<button type="button" disabled={busy} onClick={()=>run(signal=>send(pending.current,signal))}>Retry the same WIP command</button>}
    {opened&&state&&<><p>{stage.description}</p><p>Converted contract before sales tax: {signedDollars(state.basis.netSalesCents)}</p>
      {latest&&eventSummary(latest,stage)}{state.effective&&latest?.id!==state.effective.id&&eventSummary(state.effective,stage)}
      <fieldset disabled={busy||uncertain}>{prepare&&<form onSubmit={e=>{e.preventDefault();save('prepare');}}>
        <label>Cutoff date<input required type="date" value={cutoff} onChange={e=>setCutoff(e.target.value)}/></label>
        {stage.fields.map(f=><label key={f.key}>{f.label}
          {f.options?<select required value={form[f.key]} onChange={e=>setForm({...form,[f.key]:e.target.value})}>
            <option value="">Select</option>{f.options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
          :f.money?<input required inputMode="decimal" value={form[f.key]} onChange={e=>setForm({...form,[f.key]:e.target.value})}/>
          :<textarea required maxLength={1000} value={form[f.key]} onChange={e=>setForm({...form,[f.key]:e.target.value})}/>}</label>)}
        <label>Job evidence<select required value={proof} onChange={e=>setProof(e.target.value)}><option value="">Select a current clean job document</option>
          {files.map(f=><option key={f.versionId} value={f.versionId}>{f.label}</option>)}</select></label>
        <label>Preparation notes<textarea required maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        <button type="submit" className="button primary">Save {stage.title} draft</button></form>}
      {latest?.state==='draft'&&has('submit')&&<><label>Submission reason<input required value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        {dirty&&<p>Save the edited draft before submitting it for review.</p>}
        <button className="button secondary" type="button" disabled={!notes.trim()||dirty} onClick={()=>save('submit')}>Submit saved {stage.title}</button></>}
      {review&&<><label>Decision reason<textarea value={notes} maxLength={1000} onChange={e=>setNotes(e.target.value)}/></label>
        <button className="button primary" type="button" disabled={!notes.trim()} onClick={()=>save('accept')}>Accept {stage.title}</button>
        <button className="button secondary" type="button" disabled={!notes.trim()} onClick={()=>save('return')}>Return for correction</button></>}
      </fieldset>
      {state.revision>0&&(!history||history.nextBefore)&&<button type="button" disabled={busy} onClick={more}>Load {stage.title} history</button>}
      {history&&<ol>{history.items.map(e=><li key={e.id}><details><summary>Revision {e.revision} · {e.action} · {e.cutoff}</summary>{eventSummary(e,stage)}</details></li>)}</ol>}
    </>}</section>;
}
export default function WipReview(props){
  const {record,ctx}=props;
  const scope=JSON.stringify([ctx.tenantId,ctx.entityId,ctx.subject,ctx.branchIds,ctx.grants,record.id,record.jobId]);
  return <WipReviewPanel key={scope} {...props}/>;
}
