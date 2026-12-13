import React, {useEffect, useRef, useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {centsToDollars, dollarsToCents} from './lib/supplement-format.mjs';

const readGrants=['jobs:read','customers:read','claims:read','supplements:read','contracts:read','deliveries:read','proposals:read','estimates:read','inspections:read','properties:read'];
const dispositions={
  needs_contract_evidence:'Needs contract evidence', awaiting_carrier:'Awaiting carrier response',
  requires_customer_change:'Customer change needed', no_contract_change:'No contract change proposed',
};
const statuses={draft:'Draft',prepared:'Prepared',submitted:'Reported submitted',response_received:'Reported response received',closed:'Reported closed'};
const money=c=>c===null?'Unrecorded':'$'+centsToDollars(c);
function compareAmounts(first,second,less,more,equal){
  if(first===null||second===null)return null;
  const difference=BigInt(first)-BigInt(second);
  if(difference===0n)return equal;
  return money(String(difference<0n?-difference:difference))+' '+(difference<0n?less:more);
}
const denied=()=>Object.assign(Error('Your workspace access changed. Refresh the claim before continuing.'),{status:403});
const invalid=()=>Error('The review sources could not be verified. Refresh the supplement before continuing.');
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
const ver=v=>Number.isSafeInteger(v)&&v>0;
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(v);
function checkBasis(b,claim,supplement){
  if(!b||b.claim?.id!==claim.id||b.supplement?.id!==supplement.id||!ver(b.supplementClaimRevision)||
    !id(b.supplementClaimVersionId)||!cents(b.supplement.requestedCents)||(b.supplement.responseCents!==null&&!cents(b.supplement.responseCents))||
    ![b.claim,b.supplement,...(b.contract?[b.contract]:[])].every(v=>id(v.versionId)&&ver(v.revision)&&sha(v.sha256))||
    (b.contract!==null&&(!id(b.contract?.id)||!cents(b.contract.totalCents)||b.contract.currency!=='USD'||b.contract.sourceMode!=='synthetic'||b.contract.legalAccepted!==false)))throw invalid();
}
function checkEvent(event,claim,supplement){
  if(!event||!id(event.id)||!ver(event.revision)||!sha(event.basisSha256)||!Object.hasOwn(dispositions,event.disposition)||
    !['prepare','review'].includes(event.action)||typeof event.notes!=='string'||
    (event.action==='review'&&!['confirm','return'].includes(event.decision))||
    (event.customerEvidence!==null&&(!cents(event.customerEvidence?.amountCents)||typeof event.customerEvidence?.reference!=='string')))throw invalid();
  checkBasis(event.basis,claim,supplement);
}
function EventSummary({event}){
  const title=event.action==='prepare'?'Prepared':event.decision==='confirm'?'Review confirmed':'Returned for correction';
  return <><strong>Revision {event.revision} · {title}</strong>
    <p>{dispositions[event.disposition]} · {new Date(event.createdAt).toLocaleString()}</p>
    <p>{event.notes}</p>
    {event.customerEvidence&&<><p>Staff-reported customer evidence · {event.customerEvidence.reference} · {money(event.customerEvidence.amountCents)}</p>
      <p>{compareAmounts(event.customerEvidence.amountCents,event.basis.supplement.responseCents,'below the observed carrier response.','above the observed carrier response.','The reported customer change and carrier response amounts match.')??'No carrier response amount was recorded for comparison.'}</p></>}
    <p>Supplement revision {event.basis.supplement.revision} · Claim revision {event.basis.claim.revision}
      {event.basis.contract?' · Contract revision '+event.basis.contract.revision:' · No recorded contract handoff'}</p></>;
}

export default function SupplementContractReconciliation({api,ctx,claim,job,supplement,onFailure}){
  const [report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [conflict,setConflict]=useState(false),[retry,setRetry]=useState(false);
  const [disposition,setDisposition]=useState('needs_contract_evidence'),[notes,setNotes]=useState('');
  const [includeEvidence,setIncludeEvidence]=useState(false),[reference,setReference]=useState(''),[amount,setAmount]=useState('');
  const [reviewNotes,setReviewNotes]=useState(''),[decision,setDecision]=useState('');
  const [history,setHistory]=useState(null);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  if(!readGrants.every(g=>ctx.grants.includes(g))||!ctx.branchIds.includes(job.branchId)||job.id!==supplement.jobId||
    job.branchId!==supplement.branchId||claim.id!==supplement.claimId)return null;
  const path='/v1/supplements/'+encodeURIComponent(supplement.id)+'/contract-reconciliation';
  async function session(signal){
    const session=await api.request('/auth/session',{signal});
    if(!sameReviewScope(ctx,session?.context)||typeof session.csrfToken!=='string'||!session.csrfToken)throw denied();
    return session.csrfToken;
  }
  async function load(signal,token){
    const r=await api.request(path,{signal});
    checkBasis(r?.basis,claim,supplement);
    if(!sha(r.basisSha256)||!Number.isSafeInteger(r.revision)||r.revision<0||typeof r.canPrepare!=='boolean'||typeof r.canReview!=='boolean'||
      typeof r.stale!=='boolean'||r.financialEffect!=='none'||(r.revision===0?r.latest!==null:r.latest?.revision!==r.revision))throw invalid();
    if(r.latest)checkEvent(r.latest,claim,supplement);
    if(await session(signal)!==token)throw denied();
    signal.throwIfAborted();
    setReport(r);setHistory(null);setConflict(false);
    const previous=r.latest;
    setDisposition(r.basis.contract?(previous?.disposition??'needs_contract_evidence'):'needs_contract_evidence');
    setNotes('');setIncludeEvidence(!!previous?.customerEvidence);setReference(previous?.customerEvidence?.reference??'');
    setAmount(previous?.customerEvidence?centsToDollars(previous.customerEvidence.amountCents):'');setReviewNotes('');setDecision('');
  }
  async function perform(work){
    if(active.current)return;
    const controller=new AbortController();active.current=controller;
    const signal=controller.signal;setBusy(true);setError('');setMessage('');
    try{const token=await session(signal);signal.throwIfAborted();await work(signal,token);}
    catch(e){
      if(signal.aborted)return;
      if(e.status===401||e.status===403){setReport(null);setHistory(null);pending.current=null;setRetry(false);onFailure?.(e);}
      if(e.status===409){setConflict(true);setHistory(null);}
      setError(e.status===409?'The review or its sources changed. Refresh the review before preparing another revision.':e.message||'The review could not be completed.');
    }finally{if(active.current===controller){active.current=null;setBusy(false);}}
  }
  function refresh(){void perform(async(signal,token)=>{await load(signal,token);pending.current=null;setRetry(false);});}
  function save(action){
    void perform(async(signal,token)=>{
      if(!pending.current){
        let payload;
        if(action==='prepare'){
          const amountCents=includeEvidence?dollarsToCents(amount):null;
          if(includeEvidence&&(!reference.trim()||!cents(amountCents)))throw Error('Enter a customer evidence reference and a valid USD amount.');
          payload={disposition,notes:notes.trim(),customerEvidence:includeEvidence?{reference:reference.trim(),amountCents}:null};
        }else payload={decision,notes:reviewNotes.trim()};
        if(!payload.notes)throw Error('Enter review notes.');
        pending.current={key:crypto.randomUUID(),body:JSON.stringify({action,expectedRevision:report.revision,basisSha256:report.basisSha256,...payload})};
      }
      let sent=false;
      try{
        sent=true;
        const out=await api.request(path,{method:'POST',body:pending.current.body,headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':pending.current.key},signal});
        checkEvent(out?.event,claim,supplement);
        if(out.event.revision!==report.revision+1||out.event.basisSha256!==report.basisSha256||out.event.action!==action)throw invalid();
        await load(signal,token);
        pending.current=null;setRetry(false);setMessage(action==='prepare'?'Preparation saved.':'Review decision saved.');
      }catch(e){
        if(!signal.aborted){const unknown=sent&&(!e.status||e.status>=500);setRetry(unknown);if(!unknown)pending.current=null;}
        throw e;
      }
    });
  }
  function loadHistory(){
    void perform(async(signal,token)=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(path+'/history?limit=25'+(before?'&beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||page.items.length>25||!(page.nextBeforeRevision===null||ver(page.nextBeforeRevision)))throw invalid();
      let expected=before??(report.revision+1);
      for(const event of page.items){checkEvent(event,claim,supplement);if(event.revision!==--expected)throw invalid();}
      if(page.nextBeforeRevision!==null&&(!page.items.length||page.nextBeforeRevision!==expected))throw invalid();
      if(await session(signal)!==token)throw denied();
      signal.throwIfAborted();setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  const frozen=busy||conflict||retry;
  return <section className="card padded" aria-label="Supplement and contract review"><h4>Supplement and contract review</h4>
    <button type="button" className="button secondary" disabled={busy} onClick={refresh}>{report?'Refresh review':'Open contract review'}</button>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {retry&&<p role="alert">The save may have completed. <button type="button" className="text-button" disabled={busy} onClick={()=>save(JSON.parse(pending.current.body).action)}>Retry same review save</button></p>}
    {report&&<>
      <dl className="protected-facts"><div><dt>Carrier request observed</dt><dd>{money(report.basis.supplement.requestedCents)}</dd></div>
        <div><dt>Carrier response observed</dt><dd>{money(report.basis.supplement.responseCents)} · {statuses[report.basis.supplement.status]??'Unknown status'}</dd></div>
        {report.basis.supplement.responseCents!==null&&<div><dt>Response compared with request</dt><dd>{compareAmounts(report.basis.supplement.responseCents,report.basis.supplement.requestedCents,'below the request','above the request','Same amount')}</dd></div>}
        <div><dt>Customer contract handoff</dt><dd>{report.basis.contract?report.basis.contract.title+' · '+money(report.basis.contract.totalCents)+' · revision '+report.basis.contract.revision:'No recorded handoff'}</dd></div>
      </dl>
      <p>Supplement revision {report.basis.supplement.revision} references claim revision {report.basis.supplementClaimRevision}. Current claim revision {report.basis.claim.revision}.</p>
      <p>Staff record the carrier response. Customer approval requires separate evidence. This review has no financial effect.</p>
      {report.basis.contract&&<p>The retained handoff is synthetic. Legal acceptance is unverified.</p>}
      {report.latest&&<div><h5>Latest review</h5><EventSummary event={report.latest}/></div>}
      {report.stale&&<p role="status">Source records have changed since the last review. Prepare a new revision against the current sources.</p>}
      {report.canPrepare&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('prepare');}}><fieldset disabled={frozen}><legend>Prepare a reconciliation</legend>
        <label>Disposition<select aria-label="Reconciliation disposition" value={disposition} onChange={e=>setDisposition(e.target.value)}>{Object.entries(dispositions).map(([k,v])=><option key={k} value={k} disabled={!report.basis.contract&&k!=='needs_contract_evidence'}>{v}</option>)}</select></label>
        <label><input type="checkbox" checked={includeEvidence} onChange={e=>setIncludeEvidence(e.target.checked)}/> Record customer-change evidence</label>
        {includeEvidence&&<><label>Customer evidence reference<input required maxLength={200} value={reference} onChange={e=>setReference(e.target.value)}/></label><label>Customer change amount observed (USD)<input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label></>}
        <label>Preparation notes<textarea required maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        <button className="button primary" disabled={!notes.trim()}>Save preparation</button>
      </fieldset></form>}
      {report.canReview&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('review');}}><fieldset disabled={frozen}><legend>Independent review</legend>
        <label>Review decision<select required value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Select a decision</option><option value="confirm">Confirm reconciliation</option><option value="return">Return for correction</option></select></label>
        <label>Reviewer notes<textarea required maxLength={1000} value={reviewNotes} onChange={e=>setReviewNotes(e.target.value)}/></label>
        <button className="button primary" disabled={!decision||!reviewNotes.trim()}>Save review decision</button>
      </fieldset></form>}
      {report.latest?.action==='prepare'&&!report.canReview&&!report.stale&&<p>Awaiting an independent reviewer.</p>}
      {report.revision>0&&(!history||history.nextBeforeRevision!==null)&&<button type="button" disabled={busy} className="text-button" onClick={loadHistory}>{history?'Load earlier revisions':'View review history'}</button>}
      {history&&<ol aria-label="Reconciliation history">{history.items.map(event=><li key={event.id}><EventSummary event={event}/></li>)}</ol>}
    </>}
  </section>;
}
