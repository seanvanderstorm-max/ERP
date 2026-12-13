import React,{useEffect,useRef,useState} from 'react';
import {saveFieldScan,listFieldScans,acknowledgeScan,scanScope} from './lib/field-scan-store.mjs';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {handoffReportHash} from './lib/retained-report-hash.mjs';
import InventoryOperationSource,{checkedOperation} from './InventoryOperationSource.jsx';

export default function FieldScanEntry({api,ctx,base,branch,definition,onSaved,onFailure}){
  const scope=scanScope(ctx,branch),[values,setValues]=useState({}),[items,setItems]=useState([]);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const session=useRef(null),working=useRef(false);
  const reload=async(signal)=>{const rows=await listFieldScans(scope);if(!signal.aborted)setItems(rows);};
  useEffect(()=>{
    const ctrl=new AbortController();session.current=ctrl;
    const refresh=()=>reload(ctrl.signal).catch(e=>{if(!ctrl.signal.aborted)setError(e.message);});
    refresh();window.addEventListener('focus',refresh);
    return ()=>{ctrl.abort();window.removeEventListener('focus',refresh);};
  },[scope]);
  const change=patch=>setValues(old=>({...old,...patch}));
  async function send(row,signal){
    const sessionInfo=await api.request('/auth/session',{signal});
    if(!sameReviewScope(ctx,sessionInfo.context)||!sessionInfo.csrfToken)throw Error('Reopen your current warehouse workspace to send this saved scan.');
    const r=await api.request(base,{method:'POST',body:JSON.stringify(row.body),signal,
      headers:{'content-type':'application/json','x-csrf-token':sessionInfo.csrfToken,'idempotency-key':row.key}});
    const event=await checkedOperation(r.event,branch);
    if(event.action!==row.body.action||event.actor!==ctx.subject||event.data.scanId!==row.scanId||
      event.result.scanPayloadSha256!==await handoffReportHash(row.body.data))throw Error('The receipt does not match this saved scan.');
    await acknowledgeScan(scope,row.scanId);
    if(!signal.aborted){setMessage('Scan received.');onSaved(event);}
  }
  async function process(existing){
    if(working.current)return;working.current=true;setBusy(true);setError('');setMessage('');
    const signal=session.current.signal;
    try{
      const row=existing??await saveFieldScan(scope,values);
      if(!existing&&!signal.aborted){setValues({});setMessage('Scan saved on this device.');}
      if(navigator.onLine!==false)await send(row,signal);
    }catch(e){if(!signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure?.(e);}}
    finally{try{await reload(signal);}catch(e){if(!signal.aborted)setError(e.message);}
      working.current=false;if(!signal.aborted)setBusy(false);}
  }
  return <section aria-label="Field issue scans">
    <form aria-label={definition.title+' entry'} onSubmit={e=>{e.preventDefault();process(null);}}>
      <fieldset disabled={busy}><legend>Record a field issue scan</legend>
        {definition.fields.filter(f=>!['deviceId','scanId','scannedAt'].includes(f.key)).map(f=>f.type==='operation'
          ?<InventoryOperationSource key={f.key} {...{api,onFailure,branch,base,field:f,value:values[f.key],onChange:change}}/>
          :<label key={f.key}>{f.label}<input type={f.type==='date'?'date':'text'} required value={values[f.key]??''} onChange={e=>change({[f.key]:e.target.value})}/></label>)}
        <button className="button primary" type="submit">Save field scan</button>
      </fieldset></form>
    {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
    <section aria-label="Pending field scans"><h4>Pending field scans</h4>
      {items.length===0?<p>No pending scans on this device.</p>:<ul>{items.map(row=><li key={row.scanId}>
        {row.body.data.quantity} · {row.body.data.costCode} · {new Date(row.scannedAt).toLocaleString()}
        <button type="button" disabled={busy} onClick={()=>process(row)}>Resend saved scan</button>
      </li>)}</ul>}</section>
  </section>;
}
