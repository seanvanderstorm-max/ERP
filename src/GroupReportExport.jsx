import React,{useEffect,useRef,useState} from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {groupPath} from './GroupReportingFields.jsx';
function Download({event,api,onFailure}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[api,event.sha256]);
  async function download(){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');setMessage('');
    try{
      const r=await api.request(groupPath+'/'+event.workbookId+'/exports/'+event.revision+'.csv?sha256='+event.sha256,{signal:ctrl.signal,rawResponse:true});
      if(!r.headers.get('content-type')?.toLowerCase().startsWith('text/csv'))throw Error('The server could not return the approved CSV.');
      const file=await r.blob(),digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      if(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')!==event.result.csvSha256)throw Error('The downloaded file differs from the approved export.');
      if(ctrl.signal.aborted)return;
      const href=URL.createObjectURL(file),link=document.createElement('a');link.href=href;
      link.download=/^[\w.-]+\.csv$/i.test(event.result.filename)?event.result.filename:'roofus-group-report.csv';
      link.click();setTimeout(()=>URL.revokeObjectURL(href),1000);setMessage('Downloaded CSV matches the approved group report.');
    }catch(e){if(!ctrl.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}}
    finally{if(!ctrl.signal.aborted){active.current=null;setBusy(false);}}
  }
  return <><p>{event.result.rowCount} report rows · Approved close edition {event.data.approval.revision}</p>
    <button type="button" className="button secondary" disabled={busy} onClick={download}>Download approved group CSV</button>
    {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}</>;
}
export default function GroupReportExport({detail,forms,api,onFailure}){
  if(!forms.some(f=>f.action==='request_group_export'))return null;
  return <GroupReviewPanel detail={detail} action="request_group_export" title="Approved group exports">{e=><Download event={e} {...{api,onFailure}}/>}</GroupReviewPanel>;
}
