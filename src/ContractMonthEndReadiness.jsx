import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';

const requiredGrants=['contracts:read','commercial-schedules:read','finance:read','finance:entity','shadow:read','ar-shadow:read'];
const stepKeys=['schedule','progress','certificate','forecast','measurement','billing'];
const statusLabels={missing:'No entry',pending:'Pending',approved:'Approved'};
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value);

function validSource(s){
  return s===null||s&&Number.isSafeInteger(s.revision)&&s.revision>0&&digest(s.sha256)&&
    typeof s.state==='string'&&date(s.effectiveDate)&&typeof s.recordedAt==='string'&&
    (s.amountCents===null||typeof s.amountCents==='string'&&/^-?\d+$/.test(s.amountCents));
}

function matchesReport(result,record,cutoff){
  return result?.contractId===record.id&&result.jobId===record.jobId&&result.branchId===record.branchId&&
    result.cutoff===cutoff&&result.financialEffect==='none'&&digest(result.sha256)&&
    Array.isArray(result.steps)&&result.steps.length===stepKeys.length&&result.steps.every((s,i)=>
      s?.key===stepKeys[i]&&Object.hasOwn(statusLabels,s.status)&&typeof s.label==='string'&&
      typeof s.nextAction==='string'&&validSource(s.latest)&&validSource(s.approved));
}

function Source({source,label}){
  return <details><summary>{label} · revision {source.revision}</summary>
    <dl>
      <dt>State</dt><dd>{source.state.replaceAll('_',' ')}</dd>
      <dt>Effective date</dt><dd>{source.effectiveDate}</dd>
      <dt>Recorded (UTC)</dt><dd>{source.recordedAt.slice(0,19).replace('T',' ')}</dd>
      {source.amountCents!==null&&<><dt>Recorded amount</dt><dd>{signedDollars(source.amountCents)}</dd></>}
      <dt>Source checksum</dt><dd><code className="delivery-hash">{source.sha256}</code></dd>
    </dl>
  </details>;
}

function Checklist({api,record,onFailure}){
  const today=localCalendarDay();
  const [cutoff,setCutoff]=useState(today),[result,setResult]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[api]);

  async function review(event){
    event.preventDefault();
    if(active.current)return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);setError('');setResult(null);
    try{
      const url='/v1/contracts/'+encodeURIComponent(record.id)+'/month-end-readiness?'+new URLSearchParams({cutoff});
      const response=await api.request(url,{signal:controller.signal});
      if(controller.signal.aborted)return;
      if(!matchesReport(response,record,cutoff))throw Error('The job or report changed. Reopen the contract and review again.');
      setResult(response);
    }catch(e){
      if(controller.signal.aborted)return;
      setError(e.status===403?'Your access to this report changed. Reopen the contract.':e.message||'Could not load the month-end report.');
      if(e.status===401||e.status===403)onFailure?.(e);
    }finally{
      if(active.current===controller){active.current=null;setBusy(false);}
    }
  }

  return <section className="card padded" aria-label="Month-end readiness">
    <h2>Month-end readiness</h2>
    <form className="protected-form" onSubmit={review}>
      <label>Review through (UTC)<input type="date" required max={today} value={cutoff} disabled={busy}
        onChange={e=>{setCutoff(e.target.value);setResult(null);setError('');}}/></label>
      <div><button className="button secondary" type="submit" disabled={busy||!cutoff}>Review month-end readiness</button></div>
    </form>
    {busy&&<p role="status">Loading job records…</p>}
    {error&&<p role="alert">{error}</p>}
    {result&&<>
      <p role="status">{result.steps.filter(s=>s.status==='approved').length} of {result.steps.length} steps approved through {result.cutoff}.</p>
      {result.steps.every(s=>s.status==='missing')&&<p>This job has no month-end entries through this date. Start by entering the schedule of values for the accepted contract.</p>}
      <ol className="crm-history" aria-label="Month-end steps">
        {result.steps.map(step=><li key={step.key}>
          <div><strong>{step.label}</strong><span className="badge">{statusLabels[step.status]}</span></div>
          {step.nextAction&&<p>{step.nextAction}</p>}
          {step.latest&&<Source source={step.latest} label="Latest entry"/>}
          {step.approved&&step.approved.sha256!==step.latest?.sha256&&<Source source={step.approved} label="Last approved entry"/>}
        </li>)}
      </ol>
    </>}
  </section>;
}

export default function ContractMonthEndReadiness({api,ctx,record,onFailure}){
  if(record.state!=='converted'||!record.jobId||!requiredGrants.every(grant=>ctx.grants.includes(grant)))return null;
  const scope=JSON.stringify([record.id,record.jobId,record.branchId,ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants]);
  return <Checklist key={scope} {...{api,record,onFailure}}/>;
}
