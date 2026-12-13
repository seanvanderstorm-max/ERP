import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
export default function InvoicePayerBalances({api,ctx,job,pin,onFailure,sourceId}){
 const path='/v1/cash-preparation/invoices/'+pin.invoiceId+'/payer-responsibility/'+pin.invoiceVersionId+'/'+sourceId,action=useAmendmentAction({api,ctx,path,onFailure}),[v,setView]=useState(null);
 async function load(signal){
  setView(null);const r=await api.request(path,{signal});
  if(r.invoice?.id!==pin.invoiceId||r.invoice.versionId!==pin.invoiceVersionId||r.invoice.customerId!==job.customerId||r.reviewedPayers?.sourceId!==sourceId)throw Error('Reopen the selected invoice and payer statement.');
  if(!signal.aborted)setView(r.reviewedPayers);
 }
 return <div><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(load)}>Compare carrier and homeowner balances</button>
 {action.error&&<p role="alert">{action.error}</p>}{v&&<section aria-label="Reviewed payer balances"><p>Verified statement · {v.asOf} · {v.sourceReference}</p>
 {v.payers.map(p=><div key={p.payerRole+'-'+p.payerName}><strong>{p.payerName} · {p.remainingCents===null?'Reconciliation needed':signedDollars(p.remainingCents)+' remaining'}</strong>
 <p>{p.payerRole} · Assigned {signedDollars(p.assignedCents)} · Statement balance {signedDollars(p.outstandingCents)} · Applied receipts {signedDollars(p.appliedCents)}</p>
 {p.applications.map(a=><p key={a.applicationId}><span>{a.applicationReference}</span> · {a.applicationDate} · {signedDollars(a.amountCents)}</p>)}</div>)}
 {!!v.unassigned.length&&<p>{v.unassigned.length} applications need payer allocation.</p>}</section>}</div>;
}