import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {payerRoles,same,validPin} from './lib/collection-applications.mjs';
import {blankPortion,blankSourceEvidence,invoiceRecordCommand,openDisputeCommand,validNativeInvoicePage} from './lib/collection-disputes.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {collectionText} from './lib/mortgage-endorsements.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export const invoiceStates={awaiting_review:'Awaiting independent review',verified:'Verified',returned:'Returned',voided:'Voided'};
const blankInvoice=()=>({kind:'external',sourceSystem:'',accountReference:'',invoiceReference:'',invoiceDate:'',invoice:'',balanceAsOf:'',sourceReference:'',portions:[blankPortion()],evidence:blankSourceEvidence()});
function AmountInput({label,value,onChange}){return <label>{label}<input required inputMode="decimal" maxLength={18} value={value} onChange={e=>onChange(e.target.value)}/></label>;}
export function EvidenceFacts({evidence,api,ctx,job}){
  return evidence.kind==='external_reference'?<p>External evidence {evidence.reference}{evidence.sha256&&<> · <code>{evidence.sha256}</code></>}</p>:
    <SignedEvidenceSource link={evidence} jobId={job.id} {...{api,ctx}} downloadLabel="Download collection evidence"/>;
}
export function InvoiceEntry({api,ctx,job,path,onFailure,onSaved,onCancel}){
  const action=useAmendmentAction({api,ctx,path:path+'/invoices',onFailure}),[draft,setDraft]=useState(blankInvoice),[native,setNative]=useState(null),[selection,setSelection]=useState('');
  const today=submissionCalendarDate(Date.now(),'America/Chicago'),chosen=native?.items.find(i=>i.source.invoiceId===selection);
  const set=(key,v)=>setDraft(d=>({...d,[key]:v})),alter=(n,key,value)=>setDraft(d=>({...d,portions:d.portions.map((p,i)=>i===n?{...p,[key]:value}:p)}));
  function browse(more){
    action.run(async signal=>{
      const after=more?native.nextAfterId:null,q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
      const r=await api.request(path+'/invoices/native?'+q,{signal});
      if(!validNativeInvoicePage(r,after))throw Error('The accepted invoice list could not be verified for this job.');
      if(!signal.aborted){setNative({...r,items:more?[...native.items,...r.items]:r.items});if(!more)setSelection('');}
    });
  }
  function save(e){
    e.preventDefault();action.commit(()=>invoiceRecordCommand(draft,chosen,today),(r,c)=>{
      const v=r?.event;if(!validPin(v)||v.sourceId!==v.id||v.jobId!==job.id||v.branchId!==job.branchId||v.customerId!==job.customerId||v.revision!==1||v.action!=='record'||v.financialEffect!=='none')return false;
      return ['source','balanceAsOf','portions','sourceReference','evidence'].every(k=>same(c[k],v.data[k]));
    },(r,signal)=>onSaved(signal,r.event.sourceId));
  }
  return <form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Invoice balance and payer portions</legend>
    <label>Invoice source type<select aria-label="Invoice source type" value={draft.kind} onChange={e=>set('kind',e.target.value)}>
      <option value="external">External accounting invoice</option><option value="roofus">Accepted RoofUs invoice preparation</option></select></label>
    {draft.kind==='external'?<>
      {[['sourceSystem','Source system'],['accountReference','Accounting account'],['invoiceReference','Invoice reference']].map(([k,label])=><label key={k}>{label}<input required maxLength={200} value={draft[k]} onChange={e=>set(k,e.target.value)}/></label>)}
      <label>Invoice date<input required type="date" max={today} value={draft.invoiceDate} onChange={e=>set('invoiceDate',e.target.value)}/></label>
      <AmountInput label="Invoice amount" value={draft.invoice} onChange={v=>set('invoice',v)}/></>:<>
      <button type="button" className="text-button" onClick={()=>browse(false)}>Browse accepted RoofUs invoices</button>
      {native&&<label>Accepted RoofUs invoice<select required aria-label="Accepted RoofUs invoice" value={selection} onChange={e=>setSelection(e.target.value)}>
        <option value="">Choose an invoice</option>{native.items.map(i=><option key={i.source.invoiceId} value={i.source.invoiceId}>{i.invoiceReference} · {i.invoiceDate} · {signedDollars(i.invoiceCents)}</option>)}</select></label>}
      {native?.nextAfterId&&<button type="button" className="text-button" onClick={()=>browse(true)}>Load more accepted invoices</button>}
      {chosen&&<p>{chosen.sourceSystem} · {chosen.accountReference} · Invoice {chosen.invoiceReference} · {signedDollars(chosen.invoiceCents)}</p>}</>}
    <label>Balance as of<input type="date" required max={today} min={draft.kind==='external'?draft.invoiceDate:chosen?.invoiceDate} value={draft.balanceAsOf} onChange={e=>set('balanceAsOf',e.target.value)}/></label>
    {draft.portions.map((p,i)=><fieldset key={i}><legend>Payer portion {i+1}</legend>
      <label>Payer role {i+1}<select aria-label={'Payer role '+(i+1)} value={p.payerRole} required onChange={e=>alter(i,'payerRole',e.target.value)}>
        <option value="">Choose a payer role</option>{Object.entries(payerRoles).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      <label>Payer name {i+1}<input required maxLength={200} value={p.payerName} onChange={e=>alter(i,'payerName',e.target.value)}/></label>
      <AmountInput label={'Assigned amount '+(i+1)} value={p.assigned} onChange={v=>alter(i,'assigned',v)}/><AmountInput label={'Outstanding amount '+(i+1)} value={p.outstanding} onChange={v=>alter(i,'outstanding',v)}/>
      {draft.portions.length>1&&<button type="button" className="text-button" onClick={()=>set('portions',draft.portions.filter((_,n)=>n!==i))}>Remove payer portion {i+1}</button>}</fieldset>)}
    {draft.portions.length<50&&<button type="button" className="text-button" onClick={()=>set('portions',[...draft.portions,blankPortion()])}>Add payer portion</button>}
    <label>Invoice balance source<input required maxLength={200} value={draft.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Invoice evidence source" requireExternalHash={false} documentLabel="Invoice evidence document" versionLabel="Invoice evidence version"/>
  </fieldset>{action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact invoice balance':'Save invoice balance'}</button>
    <button type="button" className="text-button" disabled={action.locked} onClick={onCancel}>Cancel invoice balance</button></form>;
}
function DisputeEntry({api,ctx,job,path,item,onFailure,onSaved,onConflict}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),[draft,setDraft]=useState(()=>({payerIndex:'',amount:'',disputedDate:'',reason:'',evidence:blankSourceEvidence()}));
  const today=submissionCalendarDate(Date.now(),'America/Chicago'),set=(key,v)=>setDraft(d=>({...d,[key]:v}));
  function save(e){
    e.preventDefault();action.commit(()=>openDisputeCommand(item,draft,today),(r,c)=>{
      const v=r?.event,d=v?.data;
      return validPin(v)&&v.action==='open'&&v.disputeId===v.id&&v.jobId===job.id&&v.branchId===job.branchId&&v.customerId===job.customerId&&v.financialEffect==='none'&&
        d.invoice.sourceId===c.invoiceSourceId&&d.invoice.review.sha256===c.invoiceSha256&&d.payer.payerIndex===c.payerIndex&&
        ['amountCents','disputedDate','reason','evidence'].every(k=>same(d[k],c[k]));
    },(r,signal)=>onSaved(signal,r.event.disputeId),onConflict);
  }
  return <form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Open a payer dispute</legend>
    <label>Disputed payer portion<select required aria-label="Disputed payer portion" value={draft.payerIndex} onChange={e=>set('payerIndex',e.target.value)}>
      <option value="">Choose a payer</option>{item.portionBalances.map(p=><option key={p.payerIndex} disabled={p.availableCents==='0'} value={String(p.payerIndex)}>{p.payerName} · {payerRoles[p.payerRole]} · {signedDollars(p.availableCents)} available</option>)}</select></label>
    <AmountInput label="Disputed amount" value={draft.amount} onChange={v=>set('amount',v)}/>
    <label>Dispute date<input required type="date" min={item.record.invoiceDate} max={today} value={draft.disputedDate} onChange={e=>set('disputedDate',e.target.value)}/></label>
    <label>Dispute reason<textarea required maxLength={1000} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Dispute evidence source" requireExternalHash={false} documentLabel="Dispute evidence document" versionLabel="Dispute evidence version"/>
  </fieldset>{action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact dispute':'Open payer dispute'}</button></form>;
}
export function InvoiceDetail({api,ctx,job,path,source,onFailure,refresh,onOpened,canOpen,onPromise}){
  const item=source.item,r=item.record,action=useAmendmentAction({api,ctx,path:path+'/invoices/'+item.sourceId,onFailure});
  const [reason,setReason]=useState(''),[retry,setRetry]=useState(null);
  function review(e){
    e.preventDefault();const mode=action.uncertain?retry:e.nativeEvent.submitter?.value;setRetry(mode);
    action.commit(()=>({action:mode,expectedRevision:item.revision,expectedSha256:item.sha256,reason:collectionText(reason,500,'the invoice source review reason')}),
      (resp,c)=>{const e=resp?.event;return validPin(e)&&e.sourceId===item.sourceId&&e.jobId===job.id&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.data.reason===c.reason;},
      (_,signal)=>refresh(signal),refresh);
  }
  return <section aria-label={'Invoice balance '+r.invoiceReference}><h4>{r.invoiceReference}</h4><p>{invoiceStates[item.status]} · {r.sourceStatus==='accepted_preparation'?'Accepted RoofUs preparation':'External accounting observation'}</p>
    {item.sourceCurrent===false&&<p>A newer or pending RoofUs invoice edition exists. These balances and their dispute history remain available. Review the current accepted invoice edition before opening another dispute.</p>}
    <p>{r.sourceSystem} · {r.accountReference} · Invoice date {r.invoiceDate} · Face amount {signedDollars(r.invoiceCents)}</p>
    <p>Balance as of {r.balanceAsOf} · Unassigned {signedDollars(item.unassignedCents)} · {r.sourceReference}</p>
    {item.portionBalances.map(p=><article key={p.payerIndex} aria-label={'Invoice payer '+p.payerName}><h5>{p.payerName} · {payerRoles[p.payerRole]}</h5>
      <p>Assigned {signedDollars(p.assignedCents)} · Outstanding {signedDollars(p.outstandingCents)} · Disputed {signedDollars(p.disputedCents)}</p><p>Available to dispute {signedDollars(p.availableCents)}</p>
      {canOpen&&item.status==='verified'&&item.sourceCurrent&&p.outstandingCents!=='0'&&<button type="button" className="text-button" onClick={()=>onPromise({sourceId:item.sourceId,reviewSha256:item.review.event.sha256,invoiceReference:r.invoiceReference,...p})}>Record payment promise</button>}</article>)}
    <EvidenceFacts evidence={r.evidence} {...{api,ctx,job}}/>
    <details><summary>Invoice balance history</summary><ol>{source.events.map(e=><li key={e.id}>{e.action} · {e.actor} · {new Date(e.createdAt).toLocaleString()} · {e.data.reason??e.data.sourceReference}</li>)}</ol></details>
    {action.error&&<p role="alert">{action.error}</p>}
    {(item.canReview||item.canVoid)&&<form className="protected-form" onSubmit={review}><fieldset disabled={action.locked}><legend>{item.canReview?'Independent invoice balance review':'Correct a recorded invoice balance'}</legend>
      <label>Invoice source review reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label></fieldset>
      {action.uncertain?<button className="button primary" disabled={action.busy}>Retry exact invoice decision</button>:item.canReview?<><button className="button primary" disabled={action.busy} value="verify">Verify invoice balance</button>
        <button className="button secondary" disabled={action.busy} value="return">Return invoice balance</button></>:<button className="button secondary" disabled={action.busy} value="void">Void invoice balance</button>}</form>}
    {canOpen&&item.status==='verified'&&item.portionBalances.some(p=>p.availableCents!=='0')&&<DisputeEntry key={item.sourceId+'-'+JSON.stringify(item.portionBalances)} {...{api,ctx,job,path,item,onFailure}} onSaved={onOpened} onConflict={refresh}/>}
  </section>;
}
