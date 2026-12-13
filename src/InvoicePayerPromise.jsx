import React,{useState} from 'react';
import CollectionPromiseEntry from './CollectionPromiseEntry.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {validInvoiceItem,validCollectionHistory,verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {payerRoles} from './lib/collection-applications.mjs';
export default function InvoicePayerPromise({api,ctx,job,pin,sourceId,onSaved,onFailure}){
 const base='/v1/jobs/'+job.id,path=base+'/collection-promises';
 const action=useAmendmentAction({api,ctx,path,onFailure}),[item,setItem]=useState(null),[target,setTarget]=useState(null);
 async function open(signal){
  const r=await api.request(base+'/collection-disputes/invoices/'+sourceId,{signal}),i=r.item;
  if(!validInvoiceItem(i,job)||i.sourceId!==sourceId||i.record.source.kind!=='roofus'||i.record.source.invoiceId!==pin.invoiceId||
     i.record.source.invoiceVersionId!==pin.invoiceVersionId||!validCollectionHistory(r.events,i,'sourceId',job)||!await verifyCollectionEvidenceHistory(r.events))throw Error('Reopen the invoice to verify the payer and invoice edition.');
  if(!signal.aborted)setItem(i);
 }
 return <div>{!target&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(open)}>Review invoice payers for a promise</button>}
 {action.error&&<p role="alert">{action.error}</p>}
 {item&&!target&&(item.status==='verified'&&item.sourceCurrent?item.portionBalances.filter(p=>p.outstandingCents!=='0').map(p=><button type="button" key={p.payerIndex} onClick={()=>setTarget({sourceId,reviewSha256:item.review.event.sha256,invoiceReference:item.record.invoiceReference,...p})}>Record promise for {p.payerName}<span className="sr-only"> · {payerRoles[p.payerRole]}</span></button>):<p>The payer source needs a current verification.</p>)}
 {target&&<CollectionPromiseEntry {...{api,ctx,job,path,target,onFailure}} onSaved={async()=>{setTarget(null);setItem(null);await onSaved();}} onCancel={()=>setTarget(null)}/>}</div>;
}