import React,{useEffect,useRef,useState} from 'react';

export default function WeeklyWorksheetDownload({api,onFailure,base,measure,day,minutes,file}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false);
  const pending=useRef(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function download(){
    if(pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setError('');setDone(false);
    try{
      const query=new URLSearchParams({day,minutes:String(minutes),sha256:file.sha256});
      const response=await api.request(base+'/'+measure.key+'/time-target/record-movement/worksheet.csv?'+query,{rawResponse:true,signal:ctrl.signal});
      if(response.headers.get('content-type')?.split(';')[0]!=='text/csv')throw Error('The download did not return a CSV worksheet.');
      const blob=await response.blob();
      const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
      if(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')!==file.sha256)
        throw Error('The downloaded worksheet differs from the displayed totals. Reopen the reconciliation.');
      if(ctrl.signal.aborted)return;
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download=file.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setDone(true);
    }catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure(e);}}
    finally{if(!ctrl.signal.aborted){pending.current=null;setBusy(false);}}
  }
  return <div><button type="button" disabled={busy} onClick={download}>Download reconciliation CSV</button>
    {done&&<p role="status">Worksheet verified against the displayed totals.</p>}
    {error&&<p role="alert">{error}</p>}</div>;
}
