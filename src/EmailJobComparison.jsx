import React,{useEffect,useState} from 'react';
import {templateDraft} from './lib/personal-email-wording.mjs';
export default function EmailJobComparison({api,context,saved,templateId,jobs}){
 const [open,setOpen]=useState(false),[jobId,choose]=useState(''),[result,setResult]=useState(null),[error,setError]=useState('');
 const job=jobs.find(j=>j.id===jobId);
 useEffect(()=>{
  setResult(null);setError('');if(!open||!job)return;
  const controller=new AbortController(),signal=controller.signal;
  (async()=>{
   const current=await api.request('/v1/operating-records/jobs/'+job.id,{signal});
   if(current.id!==job.id||current.branchId!==job.branchId||current.customerId!==job.customerId)throw Error('Reload the job selection.');
   const customer=await api.request('/v1/operating-records/customers/'+current.customerId,{signal});
   if(customer.id!==current.customerId||!customer.displayName)throw Error('The selected customer could not be verified.');
   const wording=saved.subject+' '+saved.body;
   if([context.customerName,context.jobLabel,context.invoiceNumber,context.recipientEmail].some(v=>v&&wording.toLowerCase().includes(v.toLowerCase())))throw Error('Replace details from the original record with template placeholders before comparing.');
   if(!signal.aborted)setResult({jobId:current.id,...templateDraft(templateId,{customerName:customer.displayName,jobLabel:current.name},saved)});
  })().catch(e=>{if(!signal.aborted)setError(e.message);});return ()=>controller.abort();
 },[open,job?.id,job?.branchId,job?.customerId,api,saved,context.customerName,context.jobLabel,context.invoiceNumber,context.recipientEmail,templateId]);
 return <div><button type="button" className="text-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Compare saved wording on another job</button>
 {open&&<><label>Comparison job<select value={jobId} onChange={e=>choose(e.target.value)}><option value="">Choose another job</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}</select></label>
 {error&&<p role="alert">{error}</p>}{result&&result.jobId===jobId&&<section aria-label="Second job email preview"><h4>{result.subject}</h4><p style={{whiteSpace:'pre-wrap'}}>{result.body}</p></section>}</>}</div>;
}