import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {SignatureEvidenceFields} from './AmendmentBase.jsx';
import {payerRoles,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {blankSourceEvidence,validDispute,validJobCollectionPage} from './lib/collection-disputes.mjs';
import {recordPromiseCommand,validPromiseCapacity} from './lib/collection-promises.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';

export default function CollectionPromiseEntry({api,ctx,job,path,target,onFailure,onSaved,onCancel}){
  const [selected,setSelected]=useState(target.dispute?.disputeId??''),[cases,setCases]=useState(null),[caseError,setCaseError]=useState(''),[capacity,setCapacity]=useState(null),[loadError,setLoadError]=useState(''),[version,setVersion]=useState(0);
  const [draft,setDraft]=useState(()=>({promisedBy:'',amount:'',promiseDate:'',expectedDate:'',sourceKind:'conversation',sourceReference:'',attach:false,evidence:blankSourceEvidence()}));
  const action=useAmendmentAction({api,ctx,path,onFailure}),today=submissionCalendarDate(Date.now(),'America/Chicago');
  const sourceQuery=()=>new URLSearchParams({invoiceSourceId:target.sourceId,payerIndex:String(target.payerIndex)});
  async function list(signal,more=false){
    const after=more?cases.nextAfterId:null,q=sourceQuery();q.set('limit','25');if(after)q.set('afterId',after);
    const page=await api.request(path+'/eligible-disputes?'+q,{signal});
    if(!validJobCollectionPage(page,x=>x.disputeId,after,x=>validDispute(x,job)&&x.status==='open'&&x.invoice.sourceId===target.sourceId&&x.payer.payerIndex===target.payerIndex))throw Error('The related disputes could not be verified for this payer.');
    if(!signal.aborted){setCases({...page,items:more?[...cases.items,...page.items]:page.items});setCaseError('');}
  }
  useEffect(()=>{const c=new AbortController();list(c.signal).catch(e=>{if(!c.signal.aborted){setCaseError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});return ()=>c.abort();},[api,path,target.sourceId,target.payerIndex,version]);
  useEffect(()=>{const c=new AbortController();setCapacity(null);setLoadError('');
    (async()=>{const q=sourceQuery();if(selected)q.set('disputeId',selected);
      const result=await api.request(path+'/capacity?'+q,{signal:c.signal});
      if(!validPromiseCapacity(result,target,selected))throw Error('The available promise amount could not be verified for this invoice and payer.');
      if(!c.signal.aborted)setCapacity(result);
    })().catch(e=>{if(!c.signal.aborted){setLoadError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>c.abort();
  },[api,path,target.sourceId,target.reviewSha256,target.payerIndex,selected,version]);
  const options=[...(cases?.items??[])];if(target.dispute&&!options.some(x=>x.disputeId===target.dispute.disputeId))options.unshift(target.dispute);
  const dispute=options.find(x=>x.disputeId===selected),set=(key,v)=>setDraft(d=>({...d,[key]:v}));
  function save(e){
    e.preventDefault();action.commit(()=>recordPromiseCommand(capacity,draft,dispute,today),(response,cmd)=>{
      const e=response?.event,terms=e?.data?.terms;
      return validPin(e)&&e.jobId===job.id&&e.customerId===job.customerId&&e.branchId===job.branchId&&e.action==='record'&&e.promiseId===e.id&&e.data.invoice.review.sha256===cmd.invoiceSha256&&
        e.data.invoice.sourceId===cmd.invoiceSourceId&&e.data.payer.payerIndex===cmd.payerIndex&&(e.data.dispute?.disputeId??null)===cmd.disputeId&&
        ['promisedBy','promisedCents','promiseDate','expectedDate','sourceKind','sourceReference','evidence'].every(k=>same(terms[k],cmd[k]));
    },(r,signal)=>onSaved(signal,r.event.promiseId),async()=>setVersion(n=>n+1));
  }
  return <form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Record a promise to pay</legend>
    <p>{target.invoiceReference} · {payerRoles[target.payerRole]} · {target.payerName}</p>
    <label>Related dispute<select aria-label="Related dispute" value={selected} onChange={e=>{setCapacity(null);setSelected(e.target.value);}}>
      <option value="">No related dispute</option>{options.map(d=><option key={d.disputeId} value={d.disputeId}>{d.disputedDate} · {signedDollars(d.amountCents)} · {d.reason}</option>)}</select></label>
    {cases?.nextAfterId&&<button type="button" className="text-button" onClick={()=>action.run(s=>list(s,true))}>Load more related disputes</button>}
    {capacity&&<><p>Outstanding payer balance {signedDollars(capacity.payer.outstandingCents)} · Already promised {signedDollars(capacity.promisedCents)} · Available to promise {signedDollars(capacity.availableCents)}</p>
      {capacity.dispute&&<p>Available on linked dispute {signedDollars(capacity.dispute.availableCents)}</p>}
      {!capacity.canRecord&&<p>This payer and source have no available promise entry at this time.</p>}</>}
    <label>Promised by<input required maxLength={200} value={draft.promisedBy} onChange={e=>set('promisedBy',e.target.value)}/></label>
    <label>Promise amount<input required inputMode="decimal" maxLength={18} value={draft.amount} onChange={e=>set('amount',e.target.value)}/></label>
    <label>Promise date<input required type="date" min={dispute?.disputedDate??capacity?.invoice.invoiceDate} max={today} value={draft.promiseDate} onChange={e=>set('promiseDate',e.target.value)}/></label>
    <label>Expected payment date<input required type="date" min={draft.promiseDate} value={draft.expectedDate} onChange={e=>set('expectedDate',e.target.value)}/></label>
    <label>Promise source type<select aria-label="Promise source type" value={draft.sourceKind} onChange={e=>set('sourceKind',e.target.value)}><option value="conversation">Conversation</option><option value="written">Written</option></select></label>
    <label>Promise source reference<input required maxLength={200} value={draft.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
    <label><input type="checkbox" checked={draft.attach} onChange={e=>set('attach',e.target.checked)}/>Attach promise evidence</label>
    {draft.attach&&<SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} requireExternalHash={false} label="Promise evidence source" documentLabel="Promise evidence document" versionLabel="Promise evidence version"/>}
  </fieldset>{(caseError||loadError)&&<><p role="alert">{[caseError,loadError].filter(Boolean).join(' ')}</p><button type="button" className="text-button" disabled={action.locked} onClick={()=>setVersion(n=>n+1)}>Refresh promise sources</button></>}
    {action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy||!capacity?.canRecord}>{action.uncertain?'Retry exact promise':'Save payment promise'}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={onCancel}>Cancel promise</button></form>;
}
