import React,{useState} from 'react';
import CollectionPromiseEntry from './CollectionPromiseEntry.jsx';
import CollectionPromiseRevision from './CollectionPromiseRevision.jsx';
import CollectionPromiseFulfillment from './CollectionPromiseFulfillment.jsx';
import {PromiseAsOf,JobPromisesByDate} from './CollectionPromiseAsOf.jsx';
import {EvidenceFacts} from './CollectionDisputeInvoice.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {collectionText} from './lib/mortgage-endorsements.mjs';
import {payerRoles,validPin} from './lib/collection-applications.mjs';
import {disputeReason,verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {validPromiseDetail,validPromisePage} from './lib/collection-promises.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export function PromiseTerms({terms,api,ctx,job}){
  return <><p>{terms.promisedBy} promised {signedDollars(terms.promisedCents)} on {terms.promiseDate} · Expected {terms.expectedDate}</p>
    <p>{terms.sourceKind==='written'?'Written source':'Conversation'} · {terms.sourceReference}</p>
    {terms.evidence&&<EvidenceFacts {...{api,ctx,job}} evidence={terms.evidence}/>}
    <p>Recorded by {terms.actor} · {new Date(terms.createdAt).toLocaleString()}</p></>;
}
export function PromiseDetail({api,ctx,job,path,detail,refresh,onFailure,initial}){
  const item=detail.promise,action=useAmendmentAction({api,ctx,path:path+'/'+item.promiseId,onFailure}),[voiding,setVoiding]=useState(false),[reason,setReason]=useState(''),[reference,setReference]=useState('');
  function save(e){
    e.preventDefault();action.commit(()=>({action:'void',expectedRevision:item.revision,expectedSha256:item.sha256,reason:disputeReason(reason),sourceReference:collectionText(reference,200,'the registered correction source')}),
      (resp,c)=>{const e=resp?.event;return validPin(e)&&e.action===c.action&&e.jobId===job.id&&e.promiseId===item.promiseId&&e.previousSha256===c.expectedSha256&&e.revision===c.expectedRevision+1&&e.data.reason===c.reason&&e.data.sourceReference===c.sourceReference;},
      (_,signal)=>refresh(signal,item.promiseId),signal=>refresh(signal,item.promiseId));
  }
  return <article aria-label={'Payment promise '+item.current.promisedBy}><h5>Payment promise · {item.invoice.invoiceReference}</h5>
    <p>{payerRoles[item.payer.payerRole]} · {item.payer.payerName} · {item.status==='voided'?'Voided':item.status==='fulfilled'?'Fulfilled':'Active promise'}</p>
    <p>Invoice {item.invoice.invoiceReference} · {item.invoice.sourceSystem} · {item.invoice.accountReference} · {item.invoice.invoiceDate}</p>
    <p>Payer outstanding at source {signedDollars(item.payer.outstandingCents)} · Balance as of {item.invoice.balanceAsOf}</p>
    {item.dispute?<p>Linked dispute {signedDollars(item.dispute.amountCents)} · Dispute revision {item.dispute.event.revision} · <code>{item.dispute.event.sha256}</code></p>:<p>No linked dispute.</p>}
    <section aria-label="Original promise"><h6>Original promise</h6><PromiseTerms terms={item.original} {...{api,ctx,job}}/></section>
    {item.revisions&&<><section aria-label="Current promise"><h6>Current promise</h6><PromiseTerms terms={item.current} {...{api,ctx,job}}/></section>
      <details><summary>Promise revision history</summary><ol aria-label="Promise revision history">{item.revisions.items.map(v=><li key={v.event.id}><strong>Promise revision {v.event.revision}</strong>
        <PromiseTerms terms={v} {...{api,ctx,job}}/><p style={{whiteSpace:'pre-wrap'}}>Renegotiation reason · {v.reason}</p><p>Prior terms revision {v.prior.revision} · <code>{v.prior.sha256}</code></p></li>)}</ol></details></>}
    <CollectionPromiseRevision {...{api,ctx,job,path,detail,refresh,onFailure}}/>
    <CollectionPromiseFulfillment {...{api,ctx,job,path,detail,refresh,onFailure}}/>
    <PromiseAsOf key={initial?initial.report.sha256+'-'+initial.through.sha256:item.promiseId} {...{api,ctx,job,path,detail,initial,onFailure}}/>
    {item.voided&&<p>Voided · {item.voided.reason} · {item.voided.sourceReference} · {item.voided.actor}</p>}
    {detail.canVoid&&!voiding&&<button className="text-button" type="button" onClick={()=>setVoiding(true)}>Void mistaken promise</button>}
    {voiding&&detail.canVoid&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Correct a promise entered in error</legend>
      <label>Promise correction reason<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <label>Promise correction source<input required maxLength={200} value={reference} onChange={e=>setReference(e.target.value)}/></label></fieldset>
      <button className="button secondary" disabled={action.busy}>{action.uncertain?'Retry exact promise correction':'Confirm promise correction'}</button>
      <button className="text-button" type="button" disabled={action.locked} onClick={()=>setVoiding(false)}>Cancel promise correction</button></form>}
    {action.error&&<p role="alert">{action.error}</p>}
  </article>;
}
export default function CollectionPromises({api,ctx,job,onFailure,target,clearTarget,refreshJob}){
  const path='/v1/jobs/'+encodeURIComponent(job.id)+'/collection-promises',action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[trail,setTrail]=useState([null]),[detail,setDetail]=useState(null);
  const [dated,setDated]=useState(null);
  async function getDetail(id,signal){
    const r=await api.request(path+'/'+id,{signal});
    if(!validPromiseDetail(r,job,id)||!await verifyCollectionEvidenceHistory(r.events))throw Error('The payment promise and its retained source could not be verified.');
    return r;
  }
  async function load(signal,pages=trail){
    const after=pages.at(-1),q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
    const r=await api.request(path+'?'+q,{signal});
    if(!validPromisePage(r,job,after))throw Error('The payment promise register could not be verified for this job.');
    if(!signal.aborted){setPage(r);setTrail(pages);}
  }
  async function refresh(signal,id){
    const [r]=await Promise.all([getDetail(id,signal),load(signal),refreshJob(signal)]);
    if(!signal.aborted){setDetail(r);setDated(null);clearTarget();}
  }
  return <section aria-label="Payment promises"><h4>Payment promises</h4>
    <button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(async s=>{await load(s,[null]);if(detail){const r=await getDetail(detail.promise.promiseId,s);if(!s.aborted)setDetail(r);}})}>{page?'Refresh payment promises':'Open payment promises'}</button>
    {action.error&&<p role="alert">{action.error}</p>}
    {target&&<CollectionPromiseEntry key={[target.sourceId,target.payerIndex,target.dispute?.disputeId,target.sequence].join('-')} {...{api,ctx,job,path,onFailure,target}} onSaved={refresh} onCancel={clearTarget}/>}
    {page&&<>{!page.items.length&&<p>No payment promises on this page.</p>}<ul>{page.items.map(p=><li key={p.promiseId}>{p.invoice.invoiceReference} · {p.payer.payerName} · {signedDollars(p.current.promisedCents)} · Expected {p.current.expectedDate} · {p.status}{' '}
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(async signal=>{const r=await getDetail(p.promiseId,signal);if(!signal.aborted){setDetail(r);setDated(null);clearTarget();}})}>Open promise {p.current.promisedBy}</button></li>)}</ul>
      {(trail.length>1||page.nextAfterId)&&<nav aria-label="Payment promise pages"><button type="button" className="text-button" disabled={action.locked||trail.length===1} onClick={()=>action.run(s=>load(s,trail.slice(0,-1)))}>Previous payment promises</button>
        <button type="button" className="text-button" disabled={action.locked||!page.nextAfterId} onClick={()=>action.run(s=>load(s,[...trail,page.nextAfterId]))}>Next payment promises</button></nav>}</>}
    <JobPromisesByDate {...{api,ctx,job,path,onFailure}} onOpen={async(v,signal)=>{const r=await getDetail(v.report.promiseId,signal),e=r.events[v.through.revision-1];
      if(e?.id!==v.through.id||e.sha256!==v.through.sha256)throw Error('Refresh this dated list to verify its original promise history.');
      if(!signal.aborted){setDetail(r);setDated(v);clearTarget();}}}/>
    {detail&&!target&&<PromiseDetail key={detail.promise.promiseId+'-'+detail.promise.revision} {...{api,ctx,job,path,detail,refresh,onFailure}} initial={dated}/>}
  </section>;
}
