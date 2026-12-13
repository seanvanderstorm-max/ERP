import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import CollectionPromiseRevision from './CollectionPromiseRevision.jsx';
import {validPromiseDetail} from './lib/collection-promises.mjs';
import {verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
export default function InvoicePromiseTerms({api,ctx,job,pin,promiseId,onSaved,onFailure}){
 const path='/v1/jobs/'+job.id+'/collection-promises',action=useAmendmentAction({api,ctx,path,onFailure}),[detail,setDetail]=useState(null);
 async function load(signal){
  const r=await api.request(path+'/'+promiseId,{signal}),s=r.promise?.invoice?.source;
  if(!validPromiseDetail(r,job,promiseId)||s?.kind!=='roofus'||s.invoiceId!==pin.invoiceId||s.invoiceVersionId!==pin.invoiceVersionId||!await verifyCollectionEvidenceHistory(r.events))throw Error('Refresh the invoice to verify its payment promise.');
  if(!signal.aborted)setDetail(r);
 }
 return <div><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(load)}>Review invoice promise terms</button>
 {action.error&&<p role="alert">{action.error}</p>}{detail&&<><p>Original {signedDollars(detail.promise.original.promisedCents)} · Current {signedDollars(detail.promise.current.promisedCents)}</p>
 <p>{detail.promise.current.promisedBy} · Due {detail.promise.current.expectedDate}</p>
 {detail.promise.revisions?.items.map(r=><p key={r.event.id}>{r.reason}</p>)}
 <CollectionPromiseRevision key={detail.promise.revision} {...{api,ctx,job,path,detail,onFailure}} refresh={async signal=>{await load(signal);if(!signal.aborted)await onSaved();}}/></>}</div>;
}