import React,{useState} from 'react';
import {ApplicationFacts} from './CollectionApplications.jsx';
import {candidateKey,same,validPin} from './lib/collection-applications.mjs';
import {promiseCandidates,promiseMatchCommand} from './lib/collection-promise-fulfillment.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export default function CollectionPromiseFulfillment({api,ctx,job,path,detail,refresh,onFailure}){
  const promise=detail.promise,state=detail.fulfillment,url=path+'/'+promise.promiseId,action=useAmendmentAction({api,ctx,path:url,onFailure});
  const [kind,setKind]=useState('external'),[page,setPage]=useState(null),[selection,setSelection]=useState(''),[amount,setAmount]=useState(''),[sourceReference,setReference]=useState(''),[correction,setCorrection]=useState(null);
  if(!state)return null;
  const chosen=page?.items.find(v=>candidateKey(v)===selection);
  async function browse(signal,more=false){
    const after=more?page.nextCursor:null,q=new URLSearchParams({kind,limit:'25'});if(after)q.set('after',after);
    const r=await api.request(url+'/receipt-candidates?'+q,{signal});
    if(!promiseCandidates(r,kind,after,promise))throw Error('These applications could not be verified for the promise’s invoice and named payer.');
    const items=more?[...page.items,...r.items]:r.items;
    if(new Set(items.map(candidateKey)).size!==items.length)throw Error('Refresh the list to verify the available application amounts.');
    if(!signal.aborted){setPage({...r,items});if(!more)setSelection('');}
  }
  function save(e,form){
    e.preventDefault();action.commit(()=>promiseMatchCommand(detail,form,chosen),(resp,c)=>{
      const v=resp?.event,d=v?.data;if(!validPin(v)||v.action!==c.action||v.promiseId!==promise.promiseId||v.jobId!==job.id||v.previousSha256!==c.expectedSha256||v.revision!==c.expectedRevision+1)return false;
      return c.action==='void_promise_match'?['matchId','matchSha256','reason','sourceReference'].every(k=>c[k]===d[k]):
        d.matchId===v.id&&d.promiseId===v.promiseId&&d.terms.sha256===c.termsSha256&&same(c.source,d.source)&&d.amountCents===c.amountCents&&d.sourceReference===c.sourceReference;
    },(_,signal)=>refresh(signal,promise.promiseId),async signal=>{await refresh(signal,promise.promiseId);if(!signal.aborted){setPage(null);setSelection('');setCorrection(null);}});
  }
  return <section aria-label="Promise fulfillment"><h6>Promise fulfillment</h6>
    <p>Matched to promise {signedDollars(state.matchedCents)}</p><p>Promise remaining {signedDollars(state.remainingCents)}</p>
    {action.error&&<p role="alert">{action.error}</p>}
    {detail.canBrowseReceiptSources&&detail.canMatchReceipt&&!correction&&<form className="protected-form" onSubmit={e=>save(e,{action:'match_promise_receipt',amount,sourceReference})}>
      <fieldset disabled={action.locked}><legend>Match an existing application to this promise</legend>
        <label>Promise application source<select aria-label="Promise application source" value={kind} onChange={e=>{setKind(e.target.value);setSelection('');setPage(null);}}>
          <option value="external">Verified external accounting applications</option><option value="roofus">Accepted RoofUs accounting preparations</option></select></label>
        <button type="button" className="text-button" onClick={()=>action.run(s=>browse(s))}>{page?'Refresh promise receipt applications':'Browse promise receipt applications'}</button>
        {page&&<><label>Promise receipt application<select aria-label="Promise receipt application" required value={selection} onChange={e=>setSelection(e.target.value)}><option value="">Choose an application</option>
          {page.items.map(c=><option key={candidateKey(c)} value={candidateKey(c)} disabled={c.availableCents==='0'||state.items.some(m=>m.status==='recorded'&&same(c.source,m.source))}>{c.applicationReference} · {c.receiptReference} · {c.payerName} · {signedDollars(c.availableCents)} available{c.availabilityIssue?' · '+c.availabilityIssue:''}</option>)}</select></label>
          {page.nextCursor&&<button className="text-button" type="button" onClick={()=>action.run(s=>browse(s,true))}>Load more promise receipt applications</button>}
          {!page.items.length&&<p>No eligible applications on this page for the selected invoice and payer.</p>}</>}
        {chosen&&<><ApplicationFacts item={chosen}/><p>Application available {signedDollars(chosen.availableCents)}</p></>}
        <label>Promise match amount<input inputMode="decimal" required maxLength={18} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <label>Promise match source<input required maxLength={200} value={sourceReference} onChange={e=>setReference(e.target.value)}/></label>
      </fieldset><button className="button primary" disabled={action.busy||!chosen}>{action.uncertain?'Retry exact fulfillment match':'Save promise receipt match'}</button>
    </form>}
    {state.items.map(m=><article key={m.matchId} aria-label={'Promise receipt match '+m.application.applicationReference}><h6>{m.application.applicationReference}</h6>
      <p>{m.status==='recorded'?'Matched':'Voided'} {signedDollars(m.amountCents)} · {m.sourceReference} · {m.actor}</p><ApplicationFacts item={m.application}/>
      <p>Promise terms revision {m.terms.revision} · <code>{m.terms.sha256}</code></p>
      {m.voided&&<p>Correction · {m.voided.reason} · {m.voided.sourceReference} · {m.voided.actor}</p>}
      {m.status==='recorded'&&detail.canVoidMatch&&!correction&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection({action:'void_promise_match',matchId:m.matchId,matchSha256:m.event.sha256,reason:'',sourceReference:''})}>Void promise receipt match</button>}
      {m.matchId===correction?.matchId&&<form className="protected-form" onSubmit={e=>save(e,correction)}><fieldset disabled={action.locked}><legend>Correct this fulfillment match</legend>
        <label>Promise match correction reason<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
        <label>Promise match correction source<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label>
      </fieldset><button className="button secondary" disabled={action.busy}>{action.uncertain?'Retry exact fulfillment correction':'Confirm promise match correction'}</button>
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>setCorrection(null)}>Cancel fulfillment correction</button></form>}
    </article>)}
  </section>;
}
