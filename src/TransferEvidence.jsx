import React,{createContext,useContext,useEffect,useState} from 'react';

export const TransferEvidenceContext=createContext(null);

export function TransferEvidence({source}){
  return <RetainedInventoryEdition source={source} title={'Open '+source.action.replaceAll('_',' ')} group="Verified transfer event"/>;
}
export function RetainedInventoryEdition({source,title,group,includeResult=false}){
  const scope=useContext(TransferEvidenceContext);
  const [open,setOpen]=useState(false),[record,setRecord]=useState(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  const {api,base,branch,verify,onFailure}=scope??{};
  useEffect(()=>{
    if(!open||!api)return;
    const request=new AbortController();setRecord(null);setError('');
    api.request(base+'/'+source.recordId,{signal:request.signal}).then(async r=>{
      const row=r.items?.find(e=>e.revision===source.revision);
      if(!row||row.recordId!==source.recordId||source.action&&row.action!==source.action||row.sha256!==source.sha256)
        throw Error('The original record edition could not be matched to this report.');
      const checked=await verify(row,branch);
      if(!request.signal.aborted)setRecord(checked);
    }).catch(e=>{if(!request.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure?.(e);}});
    return ()=>request.abort();
  },[open,api,base,branch,source.recordId,source.revision,source.sha256,source.action,verify,attempt]);
  const Details=scope?.Details;
  if(!scope)return <details><summary>Edition {source.revision}</summary><code>{source.recordId}</code><br/><code>{source.sha256}</code></details>;
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>{title} · Edition {source.revision}</summary>
    {open&&<>
      {error&&<p role="alert">{error} <button type="button" className="text-button" onClick={()=>setAttempt(n=>n+1)}>Retry source</button></p>}
      {record&&Details&&<div role="group" aria-label={group}><p>{record.status} · {new Date(record.createdAt).toLocaleString()}</p><code>{record.sha256}</code>
        <Details value={record.data}/>{includeResult&&<Details value={record.result}/>}</div>}</>}</details>;
}
