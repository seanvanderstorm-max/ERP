import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {checkedVariance,compareCountDate,countBuckets,countPath} from './lib/physical-stock-counts.mjs';

const quantityLabels={physical:'Physically counted',companyOwned:'Company-owned',...countBuckets};

function Comparison({api,ctx,onFailure,from,to}){
  const path=countPath(from.branchId)+'/'+from.stockId+'/variance';
  const op=useAmendmentAction({api,ctx,onFailure,path});
  const [result,setResult]=useState(null),[error,setError]=useState(''),[reason,setReason]=useState('');
  const query='?'+new URLSearchParams({fromRevision:from.revision,toRevision:to.revision});
  async function load(signal){
    const checked=await checkedVariance(await api.request(path+query,{signal}),from,to);
    if(!signal.aborted){setResult(checked);setError('');}
  }
  useEffect(()=>{
    const controller=new AbortController();
    load(controller.signal).catch(e=>{if(!controller.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>controller.abort();
  },[api,path,query]);
  function save(event){
    event.preventDefault();
    op.commit(()=>({fromRevision:from.revision,toRevision:to.revision,fromSha256:from.sha256,toSha256:to.sha256,reason:reason.trim()}),
      (r,cmd)=>r?.explanation?.fromSha256===cmd.fromSha256&&r.explanation.toSha256===cmd.toSha256&&r.explanation.reason===cmd.reason,
      async(r,signal)=>{await checkedVariance({...result,explanation:r.explanation},from,to);await load(signal);},load);
  }
  return <>{(error||op.error)&&<p role="alert" className="stock-error">{error||op.error}</p>}
    {!result&&!error&&<p role="status">Loading count comparison…</p>}
    {error&&<button type="button" className="text-button" disabled={op.busy} onClick={()=>op.run(load)}>Retry comparison</button>}
    {result&&<><div className="stock-register-scroll"><table className="stock-register" aria-label="Count differences">
      <thead><tr><th scope="col">Quantity ({to.data.unit})</th><th scope="col">Earlier count</th><th scope="col">Later count</th><th scope="col">Change</th></tr></thead>
      <tbody>{Object.entries(quantityLabels).map(([key,label])=><tr key={key}><th scope="row">{label}</th>
        <td>{from.quantities[key]}</td><td>{to.quantities[key]}</td><td>{result.delta[key]}</td></tr>)}</tbody>
    </table></div>
    {result.explanation?<div role="group" aria-label="Saved variance explanation"><h5>Saved variance explanation</h5>
      <p>{result.explanation.reason}</p><small>Recorded {new Date(result.explanation.createdAt).toLocaleString()} · {result.explanation.actor}</small></div>
    :result.canExplain?<form className="stock-review" onSubmit={save}>
      <label>Variance explanation<textarea value={reason} onChange={e=>setReason(e.target.value)} required rows="2" maxLength={1000} disabled={op.locked}/></label>
      <button className="button secondary" disabled={op.busy||!reason.trim()}>{op.uncertain?'Retry same explanation':'Save explanation'}</button>
    </form>:<p>No explanation recorded for this pair.</p>}</>}
  </>;
}

export default function StockCountVariance({api,ctx,onFailure,detail,cutoff}){
  const [selection,setSelection]=useState(null);
  const counts=new Map();
  for(const e of [detail.accepted,...detail.items]){
    if(e?.status==='accepted'&&e.data.countDate<=cutoff)counts.set(e.revision,e);
  }
  const options=Array.from(counts.values()).sort(compareCountDate);
  const from=counts.get(selection?.from)??options.at(-2),to=counts.get(selection?.to)??options.at(-1);
  return <section aria-label="Compare accepted counts"><h4>Compare accepted counts</h4>
    {options.length<2?<p>{detail.nextBeforeRevision?'Load older editions below to find an earlier accepted count.':'Two accepted counts through the selected date are needed for a comparison.'}</p>:
    <><div className="stock-filters">{[['from','Earlier accepted count',from],['to','Later accepted count',to]].map(([key,label,chosen])=>
      <label key={key}>{label}<select value={chosen.revision} onChange={e=>setSelection({from:from.revision,to:to.revision,[key]:Number(e.target.value)})}>
        {options.map(e=><option key={e.id} value={e.revision}>{e.data.countDate} · Edition {e.revision} · {e.data.sourceReference}</option>)}</select></label>)}</div>
      {compareCountDate(from,to)<0?<Comparison key={from.sha256+to.sha256} {...{api,ctx,onFailure,from,to}}/>:<p>Choose two editions in physical count date order. For counts on the same day, choose the lower edition first.</p>}
    </>}
  </section>;
}
