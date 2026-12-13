import React,{useEffect,useRef,useState} from 'react';
import {matchesMeasurementDetail,measurementPin,validMeasurementPage} from './lib/claim-measurement-evidence.mjs';

const canRead=ctx=>['claims:read','jobs:read','takeoffs:read','documents:read','properties:read'].every(grant=>ctx.grants.includes(grant));

export function PinnedMeasurement({pin,...props}){
  if(!pin)return null;
  return <PinnedDetail key={pin.versionId+pin.sha256} pin={pin} {...props}/>;
}

function PinnedDetail({pin,api,ctx,claimId,onFailure}){
  const [detail,setDetail]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>{active.current?.abort();},[api,claimId]);
  async function open(){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{
      const result=await api.request('/v1/claims/'+encodeURIComponent(claimId)+'/roof-measurements/'+encodeURIComponent(pin.versionId),{signal:ctrl.signal});
      if(!matchesMeasurementDetail(result,pin))throw Error('The source did not match the saved measurement version.');
      if(!ctrl.signal.aborted)setDetail(result);
    }catch(err){
      if(!ctrl.signal.aborted){
        setDetail(null);setError(err.message||'The reviewed measurement could not be opened.');
        if(err.status===401||err.status===403)onFailure?.(err);
      }
    }finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  return <details><summary>Reviewed measurement · revision {pin.revision}</summary>
    <p>Takeoff {pin.takeoffId}<br/>Version {pin.versionId}<br/>SHA-256 {pin.sha256}</p>
    {canRead(ctx)&&<>
      {!detail&&<button type="button" className="text-button" disabled={busy} onClick={open}>Open reviewed measurement</button>}
      {busy&&<p role="status">Opening measurement…</p>}
      {error&&<p role="alert">{error}</p>}
      {detail&&<><h4>{detail.title}</h4><div className="bulk-preview-scroll"><table><caption>Reviewed quantities</caption>
        <thead><tr><th scope="col">Measurement</th><th scope="col">Base quantity</th><th scope="col">With waste</th><th scope="col">Unit</th></tr></thead>
        <tbody>{detail.quantities.map(q=><tr key={q.key}><th scope="row">{q.label} · {q.key}</th><td>{q.baseQuantity}</td><td>{q.quantityWithWaste}</td><td>{q.unit}</td></tr>)}</tbody>
      </table></div></>}
    </>}
  </details>;
}

export default function ClaimLineMeasurement({api,claimId,ctx,index,pin,onChange,onFailure}){
  const [page,setPage]=useState(null),[before,setBefore]=useState([]),[cursor,setCursor]=useState('');
  const [selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>{active.current?.abort();},[api,claimId]);
  const readable=canRead(ctx);
  const source=page?.records.find(record=>record.versionId===selected);
  async function load(after,prior){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{
      const query=new URLSearchParams({limit:'50'});if(after)query.set('afterId',after);
      const result=await api.request('/v1/claims/'+encodeURIComponent(claimId)+'/roof-measurements?'+query,{signal:ctrl.signal});
      if(!validMeasurementPage(result)||result.nextCursor===after||prior.includes(result.nextCursor))
        throw Error('The reviewed measurement list could not be verified.');
      if(!ctrl.signal.aborted){setPage(result);setCursor(after);setBefore(prior);setSelected('');}
    }catch(err){
      if(!ctrl.signal.aborted){
        setError(err.message||'Unable to load the reviewed measurements.');
        if(err.status===401||err.status===403){setPage(null);onFailure?.(err);}
      }
    }finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  const close=()=>{setPage(null);setSelected('');setError('');};
  return <div>
    <PinnedMeasurement {...{pin,api,ctx,claimId,onFailure}}/>
    {readable&&<>
      {!page&&<button type="button" className="text-button" aria-label={'Choose reviewed measurement '+index}
        disabled={busy} onClick={()=>load('',[])}>Choose reviewed measurement</button>}
      {pin&&<button type="button" className="text-button" aria-label={'Remove measurement link '+index}
        disabled={busy} onClick={()=>{onChange(undefined);close();}}>Remove measurement link</button>}
      {busy&&<p role="status">Loading reviewed measurements…</p>}
      {error&&<p role="alert">{error}</p>}
      {page&&<fieldset disabled={busy}><legend>Reviewed measurements on this job</legend>
        {page.records.length?<><label>Reviewed measurement<select aria-label={'Reviewed measurement '+index} value={selected} onChange={e=>setSelected(e.target.value)}>
          <option value="">Select a reviewed version</option>{page.records.map(record=><option key={record.versionId} value={record.versionId}>{record.title} · revision {record.revision}</option>)}
        </select></label>
          <button type="button" disabled={!source} className="button secondary" aria-label={'Use reviewed measurement '+index}
            onClick={()=>{onChange(measurementPin(source));close();}}>Use reviewed measurement</button></>:<p>No reviewed measurements on this job.</p>}
        {before.length>0&&<button type="button" className="text-button" onClick={()=>load(before.at(-1),before.slice(0,-1))}>Previous measurements</button>}
        {page.nextCursor&&<button type="button" className="text-button" onClick={()=>load(page.nextCursor,[...before,cursor])}>Next measurements</button>}
        <button type="button" className="text-button" onClick={close}>Close measurement picker</button>
      </fieldset>}
    </>}
  </div>;
}
