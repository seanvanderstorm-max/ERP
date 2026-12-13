import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {centsToDollars} from './lib/supplement-format.mjs';
import {checkKinds,checkStates,positiveDollars,validHeldCheck} from './lib/held-checks.mjs';
import MortgageCollectionCase,{MortgageCaseBrowser} from './MortgageCollectionCase.jsx';
import HeldCheckReturns from './HeldCheckReturns.jsx';
import {InstrumentAmounts} from './MortgageInstrumentStatus.jsx';
import {afterReportedRelease,learnedReleaseDate,validInstrumentStatus} from './lib/check-instrument-status.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';

const blank=()=>({kind:'mortgage_held',checkReference:'',holder:'',sourceReference:'',date:'',learnedDate:'',amount:'',releaseReference:''});
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const today=()=>localCalendarDay();

function Register({api,ctx,claim,job,onFailure}){
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/held-checks';
  const [list,setList]=useState(null),[detail,setDetail]=useState(null),[history,setHistory]=useState(null);
  const [mode,setMode]=useState(''),[form,setForm]=useState(blank),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState('');
  const [caseTarget,setCaseTarget]=useState(null);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const write=ctx.grants.includes('claim-collections:write')&&job.state!=='archived';
  const check=detail?.latest,releasing=mode==='release';
  function set(field,value){setForm(current=>({...current,[field]:value}));}
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  function scope(r){
    return r?.claimId===claim.id&&hash(r.claimSha256)&&r.financialEffect==='none';
  }
  async function loadList(signal,more=false){
    const before=more&&list?.nextCursor,r=await api.request(path+(before?'?afterId='+encodeURIComponent(before):''),{signal});
    if(!scope(r)||!Array.isArray(r.items)||!r.items.every(e=>validHeldCheck(e,claim)&&(!r.instrumentStatuses?.[e.checkId]||validInstrumentStatus(r.instrumentStatuses[e.checkId],e)))||
      !(r.nextCursor===null||typeof r.nextCursor==='string'&&r.nextCursor!==before))throw Error('The check register could not be verified.');
    if(!signal.aborted){setList({...r,instrumentStatuses:{...(more?list.instrumentStatuses:{}),...r.instrumentStatuses},items:[...(more?list.items:[]),...r.items]});setDetail(null);setHistory(null);setCaseTarget(null);}
  }
  async function openCheck(signal,id){
    const r=await api.request(path+'/'+encodeURIComponent(id),{signal});
    if(!scope(r)||!validHeldCheck(r.latest,claim)||r.latest.checkId!==id||r.instrumentStatus&&!validInstrumentStatus(r.instrumentStatus,r.latest))throw Error('The selected check could not be verified.');
    if(!signal.aborted){setDetail(r);setHistory(null);}
  }
  function browse(){
    run(async signal=>{
      const before=history?.nextBeforeRevision;
      const r=await api.request(path+'/'+encodeURIComponent(check.checkId)+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!Array.isArray(r?.items)||!r.items.every(e=>validHeldCheck(e,claim)&&e.checkId===check.checkId))throw Error('The check history could not be verified.');
      if(!signal.aborted)setHistory({items:[...(history?.items??[]),...r.items],nextBeforeRevision:r.nextBeforeRevision});
    });
  }
  function start(mode){setMode(mode);setMessage('');setError('');setForm(blank());setConflict(false);}
  function submit(e){
    e.preventDefault();
    run(async signal=>{
      if(!pending.current){
        const amount=positiveDollars(form.amount);
        if(releasing&&BigInt(amount)>BigInt(check.remainingCents))throw Error('The reported release exceeds the remaining hold.');
        const body=releasing?{claimSha256:detail.claimSha256,expectedRevision:check.revision,expectedSha256:check.sha256,
          releaseReference:form.releaseReference.trim(),sourceReference:form.sourceReference.trim(),releaseDate:form.date,amountCents:amount,
          ...learnedReleaseDate(detail.instrumentStatus,form.date,form.learnedDate,submissionCalendarDate(Date.now(),'America/Chicago'))}:
          {claimSha256:list.claimSha256,kind:form.kind,checkReference:form.checkReference.trim(),holder:form.holder.trim(),
            sourceReference:form.sourceReference.trim(),checkDate:form.date,faceCents:amount};
        pending.current={body:JSON.stringify(body),key:crypto.randomUUID(),path:releasing?path+'/'+encodeURIComponent(check.checkId)+'/releases':path,
          revision:releasing?check.revision+1:1,checkId:releasing?check.checkId:null};
      }
      const command=pending.current;
      let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen this claim in the current workspace.');
        sending=true;
        const result=await api.request(command.path,{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.key},body:command.body});
        if(signal.aborted)return;
        const event=result?.event;
        if(!validHeldCheck(event,claim)||event.revision!==command.revision||command.checkId&&event.checkId!==command.checkId)throw Error('Retry the exact action to verify the check record.');
        pending.current=null;setUncertain(false);setMode('');setHistory(null);
        setDetail({claimSha256:event.claimSha256,latest:event,instrumentStatus:afterReportedRelease(releasing?detail.instrumentStatus:null,event)});setMessage(releasing?'Release recorded.':'Held check recorded.');
      }catch(err){
        if(signal.aborted)return;
        if(err.status===409){pending.current=null;setUncertain(false);setConflict(true);throw Error((err.message||'The register changed.')+' Refresh the register to review your entries.');}
        if(sending&&(!err.status||err.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;
        throw err;
      }
    });
  }
  return <section className="card padded" aria-label="Mortgage and joint checks"><h3>Mortgage and joint checks</h3>
    <p>Staff-reported check custody and releases. Cash receipts and bank deposits are recorded separately.</p>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{busy&&<p role="status">Loading check register…</p>}
    {!mode&&!check&&<button className="button secondary" disabled={busy} onClick={()=>run(s=>loadList(s))}>{list?'Refresh check register':'Open check register'}</button>}
    {!mode&&list&&!check&&<>
      <MortgageCaseBrowser {...{api,ctx,claim,onFailure}} onOpen={id=>{setCaseTarget(id);run(s=>openCheck(s,id));}}/>
      {write&&<button className="button secondary" disabled={busy} onClick={()=>start('register')}>Record held check</button>}
      {!list.items.length?<p>No held checks have been recorded on this claim.</p>:
        <div className="protected-records">{list.items.map(e=><article key={e.checkId}><div><strong>{e.checkReference} · {e.holder}</strong>
          <p>{checkStates[e.status]} · Remaining {signedDollars(e.remainingCents)}</p>
          {list.instrumentStatuses?.[e.checkId]&&<><p>Instrument · {list.instrumentStatuses[e.checkId].status}</p><InstrumentAmounts status={list.instrumentStatuses[e.checkId]}/></>}</div>
          <button className="button secondary" disabled={busy} onClick={()=>{setMessage('');run(s=>openCheck(s,e.checkId));}}>Open check</button></article>)}</div>}
      {list.nextCursor&&<button className="button secondary" disabled={busy} onClick={()=>run(s=>loadList(s,true))}>Load more checks</button>}
    </>}
    {check&&<>
      <h4>{checkKinds[check.kind]} · {check.checkReference}</h4><p>{check.holder} · {check.checkDate} · {check.checkSourceReference}</p>
      <p>Original {signedDollars(check.faceCents)} · Released {signedDollars(check.releasedCents)} · Remaining {signedDollars(check.remainingCents)}</p>
      <p>{checkStates[check.status]}</p>
      {(detail.instrumentStatus?.stop||detail.instrumentStatus?.returnedCheck)&&<><p>Instrument · {detail.instrumentStatus.status}</p><InstrumentAmounts status={detail.instrumentStatus}/></>}
      {!mode&&<div className="row-actions"><button className="button secondary" disabled={busy} onClick={()=>{setMessage('');run(s=>loadList(s));}}>Back to check register</button>
        {write&&check.status!=='fully_released'&&<button className="button secondary" disabled={busy} onClick={()=>start('release')}>Record check release</button>}
        {!history&&<button className="button secondary" disabled={busy} onClick={browse}>View check history</button>}</div>}
      {!mode&&<HeldCheckReturns key={'return-'+check.checkId+'-'+check.revision} {...{api,ctx,claim,job,check,onFailure}} onChange={s=>openCheck(s,check.checkId)}/>}
      {!mode&&<MortgageCollectionCase key={check.checkId+'-'+check.revision+'-'+(detail.instrumentStatus?.returnedCheck?.event.id??'')} {...{api,ctx,claim,job,check,onFailure}} initialOpen={caseTarget===check.checkId}
        onInstrumentStatus={instrumentStatus=>setDetail(d=>d?.latest?.sha256===check.sha256?{...d,instrumentStatus}:d)}/>}
      {history&&<section aria-label="Check history"><h4>Check history</h4><ol>{history.items.map(e=><li key={e.sha256}>{e.release?
        <><strong>Release {e.release.releaseReference} · {signedDollars(e.release.amountCents)}</strong><p>{e.release.releaseDate} · {e.release.sourceReference} · Remaining {signedDollars(e.remainingCents)}
          {e.release.learnedDate?' · Learned '+e.release.learnedDate:''}</p></>:
        <><strong>Original hold · {signedDollars(e.faceCents)}</strong><p>{e.checkDate} · {e.checkSourceReference} · {e.holder}</p></>}</li>)}</ol>
        {history.nextBeforeRevision&&<button disabled={busy} className="button secondary" onClick={browse}>Load earlier check history</button>}</section>}
    </>}
    {mode&&<form className="protected-form" onSubmit={submit}><fieldset disabled={busy||uncertain||conflict}>
      <legend>{releasing?'Reported release':'Original held check'}</legend>
      {releasing?<label>Release reference<input required maxLength={100} value={form.releaseReference} onChange={e=>set('releaseReference',e.target.value)}/></label>:<>
        <label>Check type<select value={form.kind} onChange={e=>set('kind',e.target.value)}>{Object.entries(checkKinds).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        <label>Check reference<input required maxLength={100} value={form.checkReference} onChange={e=>set('checkReference',e.target.value)}/></label>
        <label>Check holder<input required maxLength={200} value={form.holder} onChange={e=>set('holder',e.target.value)}/></label></>}
      <label>Source reference<input required maxLength={200} value={form.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
      <label>{releasing?'Release date':'Check date'}<input type="date" required min={releasing?check.checkDate:claim.data.lossDate} max={today()}
        value={form.date} onChange={e=>set('date',e.target.value)}/></label>
      {releasing&&(detail.instrumentStatus?.stop||detail.instrumentStatus?.returnedCheck)&&<>{detail.instrumentStatus.stop&&<p>Record a historical release dated before the stop on {detail.instrumentStatus.stop.stopDate}.</p>}
        {detail.instrumentStatus.returnedCheck&&<p>Record a historical release dated before the bank return on {detail.instrumentStatus.returnedCheck.returnDate}.</p>}
        <label>Date release was learned<input required type="date" min={form.date||check.checkDate} max={submissionCalendarDate(Date.now(),'America/Chicago')} value={form.learnedDate} onChange={e=>set('learnedDate',e.target.value)}/></label></>}
      <label>{releasing?'Released amount (USD)':'Check amount (USD)'}<input required inputMode="decimal" value={form.amount} onChange={e=>set('amount',e.target.value)}/></label>
      {releasing&&<button type="button" className="text-button" onClick={()=>set('amount',centsToDollars(check.remainingCents))}>Use remaining hold</button>}
    </fieldset>
    {conflict?<button type="button" className="button secondary" disabled={busy} onClick={()=>run(async s=>{
      if(releasing)await openCheck(s,check.checkId);else await loadList(s);if(!s.aborted)setConflict(false);
    })}>Refresh and review entries</button>:<button className="button primary" disabled={busy||releasing&&check.status==='fully_released'&&!uncertain}>
      {uncertain?'Retry exact check save':releasing?'Save reported release':'Save held check'}</button>}
    {!uncertain&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setMode('');setConflict(false);setError('');}}>Cancel</button>}</form>}
  </section>;
}
export default function HeldChecks(props){
  const {ctx,claim}=props;
  if(!['jobs:read','claims:read','claim-collections:read'].every(g=>ctx.grants.includes(g)))return null;
  const key=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,claim.id]);
  return <Register key={key} {...props}/>;
}
