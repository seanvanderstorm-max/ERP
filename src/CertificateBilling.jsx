import React,{useEffect,useRef,useState} from 'react';
import {centsToDollars} from './lib/supplement-format.mjs';

const money=cents=>cents.startsWith('-')?'−$'+centsToDollars(cents.slice(1)):'$'+centsToDollars(cents);
export default function CertificateBilling({path,api,fetchScope,onFailure}){
 const [report,setReport]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notes,setNotes]=useState('');
 const loading=useRef(false),controller=useRef(null),pending=useRef(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function run(command=null){
  if(loading.current)return;
  loading.current=true;setBusy(true);setError('');
  const ac=new AbortController();controller.current=ac;
  try{
   const token=await fetchScope(ac.signal);
   if(command){
    pending.current=command;
    await api.request(path,{method:'POST',signal:ac.signal,body:JSON.stringify(command.body),headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':command.key}});
    pending.current=null;setNotes('');
   }
   setReport(await api.request(path,{signal:ac.signal}));
  }catch(e){if(!ac.signal.aborted){
   if(e.status>=400&&e.status<500)pending.current=null;
   if(e.status===401||e.status===403){setReport(null);onFailure?.(e);}
   setError(e.message||'Could not reconcile certificate billing');
  }}finally{loading.current=false;if(!ac.signal.aborted)setBusy(false);}
 }
 function change(invoice,action){
  run({key:crypto.randomUUID(),body:{action,invoiceId:invoice.id,invoiceVersionId:invoice.versionId,
   expectedLinkSha256:invoice.linkSha256,certificateSha256:report.certificateSha256,notes}});
 }
 return <section aria-label="Certificate billing reconciliation"><h4>Certificate billing reconciliation</h4>
  <button type="button" disabled={busy||!!pending.current} onClick={()=>run()}>{report?'Refresh linked billing':'Reconcile certificate billing'}</button>
  {error&&<p role="alert">{error}</p>}{pending.current&&<button type="button" disabled={busy} onClick={()=>run(pending.current)}>Retry the same billing link</button>}
  {report&&<><p>{report.amountBasis==='net_sales'?'Contract values before sales tax':'Contract values including sales tax'}</p>
   <dl>{[['Certified',report.certifiedCents],['Linked invoices less accepted credits',report.netBilledCents],['Certified amount awaiting billing',report.outstandingCents],
    ['Billing above certification',report.excessCents]].map(([label,c])=><React.Fragment key={label}><dt>{label}</dt><dd>{money(c)}</dd></React.Fragment>)}</dl>
   {report.reviewRequired&&<p role="status">Review the linked invoices with changed or pending billing evidence.</p>}
   <fieldset disabled={busy||!!pending.current}>{report.canLink&&<label>Billing link reason<textarea maxLength={1000} value={notes} onChange={ev=>setNotes(ev.target.value)}/></label>}
    {report.invoices.length===0&&<p>No accepted billing preparations for this contract.</p>}
    {report.invoices.map(i=><div key={i.id}>
     <strong>{i.reference} · {money(i.amountCents)}</strong> · {i.linked?'Linked to this certificate':i.otherApplication?'Linked to another application':'Available to link'}
     {i.correctionPending&&<p>Invoice correction pending review.</p>}
     {i.linked&&i.needsReview&&<p>Amount at link {money(i.pinnedAmountCents)} · Current accepted amount {money(i.amountCents)}</p>}
     {i.credits.map(cr=><p key={cr.id}>Credit {cr.reference} · {money(cr.amountCents)}{cr.correctionPending?' · Pending correction':''}</p>)}
     {report.canLink&&!i.otherApplication&&!i.correctionPending&&(!i.linked||i.versionChanged)&&<button type="button" disabled={!notes.trim()} onClick={()=>change(i,'link')}>{i.linked?'Confirm revised invoice':'Link invoice'} {i.reference}</button>}
     {report.canLink&&i.linked&&<button type="button" disabled={!notes.trim()} onClick={()=>change(i,'unlink')}>Unlink {i.reference}</button>}
    </div>)}</fieldset></>}
 </section>;
}
