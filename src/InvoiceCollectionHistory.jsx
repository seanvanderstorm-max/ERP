import React,{useEffect,useRef,useState} from 'react';
import InvoicePayerBalances from './InvoicePayerBalances.jsx';
import InvoicePromiseTerms from './InvoicePromiseTerms.jsx';
import InvoicePayerPromise from './InvoicePayerPromise.jsx';
export default function InvoiceCollectionHistory({api,ctx,job,pin,jobId,onFailure}){
 const [history,setHistory]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 async function load(more=false){
   const n=++seq.current;setBusy(true);setError('');
   try{const q=new URLSearchParams({version:pin.invoiceVersionId,customer:pin.customerId,...(more?history.next:{})});
     const result=await api.request('/v1/jobs/'+encodeURIComponent(jobId)+'/collection-disputes/native/'+encodeURIComponent(pin.invoiceId)+'/history?'+q);
     if(result.invoiceId!==pin.invoiceId||result.version!==pin.invoiceVersionId||result.customerId!==pin.customerId||result.jobId!==jobId)throw Error('The selected invoice changed. Reopen it before reviewing collections.');
     if(n===seq.current)setHistory({...result,events:more?[...history.events,...result.events]:result.events});
   }catch(e){if(n===seq.current){setError(e.message);setHistory(null);onFailure(e);}}
   finally{if(n===seq.current)setBusy(false);}
 }
 return <section className="card padded" aria-label="Invoice collection history"><button type="button" className="button secondary" disabled={busy} onClick={()=>load()}>Open invoice collection history</button>
 {error&&<p role="alert">{error}</p>}{history&&<><h3>Collections for {history.reference}</h3>{history.events.length?<ol>{history.events.map(e=><li key={e.kind+e.id}><strong>{e.kind} · {e.action.replaceAll('_',' ')}</strong><p>{new Date(e.at).toLocaleString()} · revision {e.revision}</p>{job&&e.kind==='promise'&&e.action==='record'&&<InvoicePromiseTerms {...{api,ctx,job,pin,onFailure}} promiseId={e.recordId} onSaved={()=>load()}/>}{job&&e.kind==='payer'&&e.action==='verify'&&ctx.grants.includes('cash:read')&&<InvoicePayerBalances {...{api,ctx,job,pin,onFailure}} sourceId={e.recordId}/>}{job&&e.kind==='payer'&&e.action==='verify'&&ctx.grants.includes('claim-collections:write')&&<InvoicePayerPromise {...{api,ctx,job,pin,onFailure}} sourceId={e.recordId} onSaved={()=>load()}/>}</li>)}</ol>:<p>No payer, dispute or promise history recorded for this invoice edition.</p>}
 {history.next&&<button type="button" disabled={busy} onClick={()=>load(true)}>More collection history</button>}</>}</section>;
}
