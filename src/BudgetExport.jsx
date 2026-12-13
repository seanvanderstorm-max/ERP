import React,{useEffect,useRef,useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function BudgetExport({event,api,forms,onFailure}){
  const active=useRef(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  useEffect(()=>()=>active.current?.abort(),[api,event.sha256]);
  if(event.action!=='export_outlook'||!forms.some(f=>f.action==='export_outlook'))return null;
  async function download(){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');setMessage('');
    try{
      const route='/v1/operating-budgets/'+event.workbookId+'/exports/'+event.revision+'.csv?sha256='+event.sha256;
      const result=await api.request(route,{signal:ctrl.signal,rawResponse:true});
      if(!result.headers.get('content-type')?.toLowerCase().startsWith('text/csv'))throw Error('An approved CSV was not returned.');
      const blob=await result.blob(),hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
      const fingerprint=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
      if(fingerprint!==event.result.csvSha256)throw Error('The downloaded figures differ from the approved export.');
      if(ctrl.signal.aborted)return;
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download=/^[\w.-]+\.csv$/i.test(event.result.filename)?event.result.filename:'roofus-approved-outlook.csv';
      link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Downloaded CSV matches the approved outlook.');
    }catch(e){if(!ctrl.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}}
    finally{if(!ctrl.signal.aborted){active.current=null;setBusy(false);}}
  }
  return <section aria-label="Approved outlook spreadsheet"><h4>Approved outlook spreadsheet</h4>
    <p>{event.result.rowCount} rows · Outlook profit <strong>{showCents(event.result.netIncomeCents)}</strong> · Approval edition {event.data.approval.revision}</p>
    <button className="button secondary" type="button" onClick={download} disabled={busy}>Download approved outlook CSV</button>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}</section>;
}
