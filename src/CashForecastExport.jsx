import React,{useEffect,useRef,useState} from 'react';
import {cashPath} from './CashForecastFields.jsx';

export default function CashForecastExport({api,history,forms,onFailure}){
  const requests=history.filter(e=>e.action==='request_forecast_export').slice().reverse();
  const [selection,select]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[verified,setVerified]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[api]);
  if(!requests.length||!forms.some(f=>f.action==='request_forecast_export'))return null;
  const chosen=requests.find(e=>e.sha256===selection)??requests[0];
  async function download(){
    if(active.current)return;const abort=new AbortController();active.current=abort;setError('');setVerified('');setBusy(true);
    try{
      const path=cashPath+'/'+chosen.planId+'/exports/'+chosen.revision+'.csv?sha256='+encodeURIComponent(chosen.sha256);
      const response=await api.request(path,{signal:abort.signal,rawResponse:true});
      if(!response.headers.get('content-type')?.toLowerCase().startsWith('text/csv'))throw Error('The server could not verify this CSV export.');
      const blob=await response.blob();
      const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
      const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      if(hex!==chosen.result.csvSha256)throw Error('The downloaded bytes do not match the saved forecast export.');
      if(abort.signal.aborted)return;
      const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;
      a.download=/filename="(roofus-cash-forecast-[\d-]+\.csv)"/i.exec(response.headers.get('content-disposition')??'')?.[1]??'roofus-cash-forecast.csv';
      a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);setVerified(chosen.sha256);
    }catch(e){if(!abort.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}}
    finally{active.current=null;if(!abort.signal.aborted)setBusy(false);}
  }
  return <section><h3>Approved forecast exports</h3><label>Export request<select disabled={busy} value={chosen.sha256} onChange={e=>{select(e.target.value);setError('');}}>
    {requests.map(e=><option key={e.sha256} value={e.sha256}>Edition {e.revision} · {e.createdAt.slice(0,10)}</option>)}</select></label>
    <button type="button" className="button secondary" onClick={download} disabled={busy}>Download approved forecast CSV</button>
    {error&&<p role="alert">{error}</p>}{verified===chosen.sha256&&<p role="status">Downloaded CSV matches the approved export.</p>}</section>;
}
