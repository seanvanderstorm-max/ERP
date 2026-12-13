import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {assessAllocations,cents,mappingInputs,money,validSources} from './lib/commercial-carry.mjs';

const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const actions={prepare:'Draft saved',submit:'Submitted for review',accept:'Accepted',return:'Returned for correction'};
const invalid=()=>Object.assign(Error('The reconciliation could not be verified. Refresh the applications and try again.'),{code:'RECONCILIATION_DATA'});
const blank=fromKey=>({id:crypto.randomUUID(),fromKey,toKey:'',amount:'',storage:''});

function validLines(lines,amount){
  return Array.isArray(lines)&&lines.length<=100&&lines.every(l=>l&&typeof l.key==='string'&&typeof l.description==='string'&&cents(l[amount]))&&new Set(lines.map(l=>l.key)).size===lines.length;
}
function verifyTotals(report){
  const lines=report.sourceLines;
  const installed=lines.reduce((sum,l)=>sum+BigInt(l.installedCents??l.acceptedCents),0n);
  const stored=lines.reduce((sum,l)=>sum+BigInt(l.storedCents??'0'),0n);
  if('totalCents' in report&&String(installed+stored)!==report.totalCents)throw invalid();
  if(('totalInstalledCents' in report||'totalStoredCents' in report||stored>0n)&&
     (String(installed)!==report.totalInstalledCents||String(stored)!==report.totalStoredCents))throw invalid();
}
function validateEvent(e){
  if(!e||!Object.hasOwn(actions,e.action)||!Number.isSafeInteger(e.revision)||e.revision<1||!digest(e.sha256)||!digest(e.basisSha256)||
    !validLines(e.sourceLines,'acceptedCents')||!validSources(e.sourceLines)||!validLines(e.targetLines,'scheduledCents')||!Array.isArray(e.mappings)||!cents(e.totalCents))throw invalid();
  const rows=e.mappings.map(mappingInputs);
  if(rows.some(row=>!row)||assessAllocations(e.sourceLines,e.targetLines,rows).issue)throw invalid();
  verifyTotals(e);
}
function SavedMapping({event}){
  const hasStorage=event.totalStoredCents&&event.totalStoredCents!=='0';
  return <section><p>{actions[event.action]} · Schedule revision {event.sourceScheduleRevision} to {event.targetScheduleRevision} · {money(event.totalCents)}</p>
    <table><caption>Previously accepted work allocations</caption><thead><tr><th scope="col">From</th><th scope="col">To</th>{hasStorage&&<><th scope="col">Installed</th><th scope="col">Stored</th></>}<th scope="col">Total</th></tr></thead>
      <tbody>{event.mappings.map(m=><tr key={JSON.stringify([m.fromKey,m.toKey])}><td>{m.fromKey}</td><td>{m.toKey}</td>{hasStorage&&<><td>{money(BigInt(m.amountCents)-BigInt(m.storedCents??'0'))}</td><td>{money(m.storedCents??'0')}</td></>}<td>{money(m.amountCents)}</td></tr>)}</tbody>
      {hasStorage&&<tfoot><tr><th scope="row" colSpan={2}>Total carried forward</th><td>{money(event.totalInstalledCents)}</td><td>{money(event.totalStoredCents)}</td><td>{money(event.totalCents)}</td></tr></tfoot>}</table><p>{event.notes}</p></section>;
}

export default function CommercialProgressReconciliation({record,schedule,progress,ctx,api,onAccepted,onFailure}){
  const [state,setState]=useState(null),[rows,setRows]=useState([]),[history,setHistory]=useState(null);
  const [notes,setNotes]=useState(''),[reviewNotes,setReviewNotes]=useState(''),[decision,setDecision]=useState('');
  const [busy,setBusy]=useState(false),[retry,setRetry]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('');
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const url='/v1/contracts/'+encodeURIComponent(record.id)+'/commercial-reconciliation';
  async function session(signal){
    const r=await api.request('/auth/session',{signal});
    if(!sameReviewScope(ctx,r?.context)||!r.csrfToken)throw Object.assign(Error('Your access changed. Reopen the contract.'),{status:403});
    return r.csrfToken;
  }
  async function run(work){
    if(active.current)return;const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');setStatus('');
    try{const token=await session(ctrl.signal);ctrl.signal.throwIfAborted();await work(ctrl.signal,token);}
    catch(e){
      if(ctrl.signal.aborted)return;
      if([401,403,404,409,422].includes(e.status)||e.code==='RECONCILIATION_DATA'||e.code?.includes('INTEGRITY')){
        setState(null);setHistory(null);setRows([]);setRetry(false);pending.current=null;
      }
      if([401,403,404].includes(e.status))onFailure?.(e);
      setError(e.message||'Unable to open the reconciliation.');
    }finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function load(signal,token){
    const r=await api.request(url,{signal});
    if(!r||r.contractId!==record.id||!digest(r.basisSha256)||r.financialEffect!=='none'||!Number.isSafeInteger(r.revision)||
      (r.revision===0?r.latest!==null:r.latest?.revision!==r.revision)||!validLines(r.sourceLines,'acceptedCents')||!validSources(r.sourceLines)||!validLines(r.targetLines,'scheduledCents'))throw invalid();
    verifyTotals(r);
    if(r.priorProgressSha256!==progress.sha256||r.targetScheduleRevision!==schedule.revision||r.targetScheduleSha256!==schedule.sha256)throw Object.assign(Error('The accepted progress or schedule changed. Refresh the schedule and applications.'),{status:409});
    if(r.targetLines.length!==schedule.lines.length||r.targetLines.some((line,i)=>line.key!==schedule.lines[i].key||line.scheduledCents!==schedule.lines[i].scheduledCents))throw invalid();
    if(r.latest)validateEvent(r.latest);if(r.effective)validateEvent(r.effective);
    if(await session(signal)!==token)throw Object.assign(Error('Your session changed. Reopen the contract.'),{status:403});
    signal.throwIfAborted();
    const saved=r.latest?.basisSha256===r.basisSha256?r.latest.mappings:[];
    setRows(r.sourceLines.filter(l=>l.acceptedCents!=='0').flatMap(l=>{
      const matches=saved.filter(m=>m.fromKey===l.key);return matches.length?matches.map(m=>({...blank(l.key),...mappingInputs(m)})):[blank(l.key)];
    }));
    setState(r);setHistory(null);setNotes('');setReviewNotes('');setDecision('');
  }
  const latest=state?.latest,current=latest?.basisSha256===state?.basisSha256?latest:null;
  const canPrepare=state?.canPrepare&&ctx.grants.includes('commercial-schedules:write');
  const canSubmit=state?.canSubmit&&ctx.grants.includes('commercial-schedules:submit');
  const canReview=state?.canReview&&ctx.grants.includes('commercial-schedules:review')&&current?.preparedBy!==ctx.subject&&current?.actor!==ctx.subject;
  const checked=assessAllocations(state?.sourceLines??[],state?.targetLines??[],rows);
  const canonical=maps=>JSON.stringify(maps.map(m=>[m.fromKey,m.toKey,m.amountCents,m.storedCents??'0']).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const dirty=canPrepare&&canSubmit&&(notes.trim()||checked.issue||canonical(checked.mappings)!==canonical(current?.mappings??[]));
  function edit(id,data){setRows(prev=>prev.map(r=>r.id===id?{...r,...data}:r));}
  function save(action){
    void run(async(signal,token)=>{
      if(!pending.current){
        const input={action,expectedRevision:state.revision,expectedSha256:latest?.sha256??null,basisSha256:state.basisSha256,notes:(action==='prepare'?notes:reviewNotes).trim()};
        if(action==='prepare')input.mappings=checked.mappings;
        pending.current={action,key:crypto.randomUUID(),body:JSON.stringify(input)};
      }
      const cmd=pending.current;
      try{
        const out=await api.request(url,{method:'POST',signal,body:cmd.body,headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':cmd.key}});
        validateEvent(out?.event);if(out.event.action!==cmd.action||out.event.revision!==state.revision+1)throw invalid();
        await load(signal,token);pending.current=null;setRetry(false);setStatus(actions[cmd.action]+'.');
        if(cmd.action==='accept')onAccepted?.();
      }catch(e){if(!signal.aborted){const unknown=!e.status||e.status>=500;setRetry(unknown);if(!unknown)pending.current=null;}throw e;}
    });
  }
  function more(){
    void run(async(signal,token)=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(url+'/history?limit=25'+(before?'&beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||page.items.length>25)throw invalid();
      let n=before??state.revision+1;
      for(const e of page.items){validateEvent(e);if(e.revision!==--n)throw Object.assign(Error('Reconciliation history changed. Refresh reconciliation.'),{status:409});}
      if(page.nextBeforeRevision!==null&&(!page.items.length||page.nextBeforeRevision!==n))throw invalid();
      if(await session(signal)!==token)throw Object.assign(Error('Your session changed. Reopen the contract.'),{status:403});
      signal.throwIfAborted();setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  const locked=busy||retry;
  return <section className="card padded protected-form" aria-label="Reconcile previously accepted work"><h4>Reconcile previously accepted work</h4>
    <button type="button" className="button secondary" disabled={locked} onClick={()=>run(load)}>{state||error?'Refresh reconciliation':'Open reconciliation'}</button>
    {error&&<p role="alert">{error}</p>}{status&&<p role="status">{status}</p>}
    {retry&&<button type="button" disabled={busy} onClick={()=>save(pending.current?.action)}>Retry reconciliation save</button>}
    {state&&<>
      <p>{state.blockedReason||(state.needed?(checked.withStorage?'Assign installed work and stored materials separately to the revised schedule. Stored dollars stay available to record as installed on a later application.':'Allocate previously accepted work to the revised schedule.'):'Previously accepted balances are accounted for on the current schedule.')}</p>
      {latest&&<SavedMapping event={latest}/>}
      {canPrepare&&<form onSubmit={e=>{e.preventDefault();save('prepare');}}><fieldset disabled={locked}><legend>Allocate accepted work from schedule {state.sourceScheduleRevision} to {state.targetScheduleRevision}</legend>
        {state.sourceLines.filter(l=>l.acceptedCents!=='0').map(l=>{
          const group=rows.filter(r=>r.fromKey===l.key),sent=checked.sent.get(l.key);
          return <fieldset key={l.key}><legend>{l.key} · {l.description}</legend>
            {checked.withStorage?<p>Installed {money(l.installedCents)} · Assigned {money(sent.installed)}<br/>Stored {money(l.storedCents)} · Assigned {money(sent.stored)}</p>:
              <p>Accepted {money(l.acceptedCents)} · Assigned {money(sent.installed)}</p>}
            {group.map((r,i)=><div key={r.id}>
              <label>Destination for {l.key} allocation {i+1}<select required value={r.toKey} onChange={e=>edit(r.id,{toKey:e.target.value})}><option value="">Choose a revised work item</option>{state.targetLines.map(t=><option key={t.key} value={t.key}>{t.key} · {t.description}</option>)}</select></label>
              <label>{checked.withStorage?'Installed amount':'Amount'} for {l.key} allocation {i+1} (USD)<input required={!checked.withStorage} maxLength={20} inputMode="decimal" value={r.amount} onChange={e=>edit(r.id,{amount:e.target.value})}/></label>
              {checked.withStorage&&<label>Stored amount for {l.key} allocation {i+1} (USD)<input maxLength={20} inputMode="decimal" value={r.storage} onChange={e=>edit(r.id,{storage:e.target.value})}/></label>}
              {group.length>1&&<button type="button" onClick={()=>setRows(prev=>prev.filter(x=>x.id!==r.id))}>Remove {l.key} allocation {i+1}</button>}</div>)}
            <button type="button" className="button secondary" disabled={group.length>=state.targetLines.length} onClick={()=>setRows(prev=>[...prev,blank(l.key)])}>Add destination for {l.key}</button>
          </fieldset>;
        })}
        <table><caption>Revised work item capacity</caption><thead><tr><th scope="col">Work item</th><th scope="col">Scheduled</th>{checked.withStorage&&<><th scope="col">Installed</th><th scope="col">Stored</th></>}<th scope="col">Assigned</th></tr></thead>
        <tbody>{state.targetLines.map(l=>{const assigned=checked.received.get(l.key);return <tr key={l.key}><th scope="row">{l.key} · {l.description}</th><td>{money(l.scheduledCents)}</td>{checked.withStorage&&<><td>{money(assigned.installed)}</td><td>{money(assigned.stored)}</td></>}<td>{money(assigned.installed+assigned.stored)}</td></tr>;})}</tbody></table>
        {checked.issue&&<p aria-live="polite">{checked.issue}</p>}
        <label>Preparation notes<textarea required maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        <button className="button primary" disabled={!!checked.issue||!notes.trim()}>Save reconciliation draft</button></fieldset></form>}
      {(canSubmit||canReview)&&<form onSubmit={e=>{e.preventDefault();save(canReview?decision:'submit');}}><fieldset disabled={locked}><legend>{canReview?'Independent reconciliation review':'Submit reconciliation'}</legend>
        {canReview&&<label>Review decision<select required value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose a decision</option><option value="accept">Accept reconciliation</option><option value="return">Return for correction</option></select></label>}
        <label>{canReview?'Review notes':'Submission notes'}<textarea required maxLength={1000} value={reviewNotes} onChange={e=>setReviewNotes(e.target.value)}/></label>
        {dirty&&<p>Save your allocation changes before submitting.</p>}
        <button className="button primary" disabled={!!dirty||!reviewNotes.trim()||canReview&&!decision}>{canReview?'Save reconciliation decision':'Submit reconciliation for review'}</button></fieldset></form>}
      {current?.state==='in_review'&&!canReview&&<p>A separate reviewer can accept or return this reconciliation.</p>}
      {state.revision>0&&(!history||history.nextBeforeRevision!==null)&&<button type="button" className="button secondary" disabled={locked} onClick={more}>{history?'Load earlier reconciliations':'View reconciliation history'}</button>}
      {history&&<ol aria-label="Reconciliation history">{history.items.map(e=><li key={e.id}><details><summary>Revision {e.revision} · {actions[e.action]}</summary><SavedMapping event={e}/></details></li>)}</ol>}
    </>}
  </section>;
}
