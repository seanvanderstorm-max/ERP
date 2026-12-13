import React,{useEffect,useRef,useState} from 'react';

export default function ReconciliationVerification({api,onFailure,base,branch,event}){
  const [result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const current=useRef(null);
  useEffect(()=>()=>current.current?.abort(),[]);
  if(!['prepare_cross_workflow_reconciliation','review_cross_workflow_reconciliation'].includes(event.action))return null;
  async function verify(){
    current.current?.abort();
    const request=new AbortController();current.current=request;setResult(null);setError('');setBusy(true);
    try{
      const query=new URLSearchParams({revision:event.revision,sha256:event.sha256});
      const r=await api.request(base+'/reconciliations/'+event.recordId+'/reproduce?'+query,{signal:request.signal});
      if(r.reproduced!==true||r.packet?.recordId!==event.recordId||r.packet.revision!==event.revision||r.packet.sha256!==event.sha256||
        r.scopeBranchId!==branch||r.packetSha256!==event.result.packetSha256||!Array.isArray(r.differences))throw Error('The retained reconciliation sources did not reproduce this edition.');
      if(!request.signal.aborted)setResult(r);
    }catch(e){if(!request.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure?.(e);}}
    finally{if(!request.signal.aborted)setBusy(false);}
  }
  return <div><button type="button" className="text-button" disabled={busy} onClick={verify}>Verify reconciliation sources</button>
    {error&&<p role="alert">{error}</p>}
    {result&&<div><p role="status">Reproduced from retained sources · {result.cutoff} · Edition {event.revision}</p>
      <p>{result.differences.length?result.differences.length+' reconciliation differences':'All controls matched'}</p>
      {result.differences.length>0&&<ul>{result.differences.map((item,index)=><li key={index}>{item.detail??item.kind.replaceAll('_',' ')}</li>)}</ul>}</div>}</div>;
}
