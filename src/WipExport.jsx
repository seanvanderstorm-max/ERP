import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
export default function WipExport({ctx,record,api}){
  const [cutoff,setCutoff]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[record.id,api,ctx]);
  if(!['finance:entity','finance:read','finance:export','commercial-schedules:read','shadow:read','ar-shadow:read'].every(g=>ctx.grants.includes(g)))return null;
  async function download(e){
    e.preventDefault();if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');setMessage('');
    try{
      const session=await api.request('/auth/session',{signal:ctrl.signal});
      if(!sameReviewScope(ctx,session.context))throw Error('Your workspace changed. Reopen the contract.');
      const pack=await api.request('/v1/contracts/'+encodeURIComponent(record.id)+'/commercial-wip/export?cutoff='+encodeURIComponent(cutoff),{signal:ctrl.signal});
      if(ctrl.signal.aborted)return;
      if(pack.report?.contract?.contractId!==record.id||pack.report.cutoff!==cutoff||!Array.isArray(pack.report.accepted)||!/^[0-9a-f]{64}$/.test(pack.sha256))throw Error('The WIP report could not be verified.');
      const url=URL.createObjectURL(new Blob([JSON.stringify(pack,null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='wip-'+record.id+'-'+cutoff+'.json';
      document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      setMessage('Downloaded '+pack.report.accepted.length+' approved revisions. '+pack.report.exceptions.length+' review exceptions.');
    }catch(e){if(!ctrl.signal.aborted)setError(e.message);}
    finally{if(!ctrl.signal.aborted){active.current=null;setBusy(false);}}
  }
  return <section className="card padded protected-form"><h3>Controller WIP reconciliation pack</h3>
    <p>Download the accepted forecasts, earned reviews, billing reconciliations and source references through the selected cutoff.</p>
    <form onSubmit={download}><label>Pack cutoff date<input required type="date" value={cutoff} onChange={e=>setCutoff(e.target.value)}/></label>
    <button type="submit" className="button secondary" disabled={busy}>Download WIP reconciliation pack</button></form>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}</section>;
}
