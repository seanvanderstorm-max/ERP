import React,{useEffect,useRef,useState} from 'react';
import {editionFields,editionPair,validEditionComparison} from './lib/claim-estimate-editions.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {PinnedMeasurement} from './ClaimLineMeasurement.jsx';

const statuses={added:'Added',removed:'Removed',changed:'Changed',unchanged:'Unchanged'};
function Value({field,line,claim,api,ctx,onFailure}){
  if(!line)return 'No source line';
  const value=line[field];
  if(value===undefined)return 'Not stated';
  if(field==='measurementEvidence')return <PinnedMeasurement pin={value} claimId={claim.id} {...{api,ctx,onFailure}}/>;
  if(field.endsWith('Cents'))return signedDollars(value);
  if(field==='unitRateUsd')return '$'+value;
  return value;
}
function EditionLines({rows,claim,api,ctx,onFailure}){
  const [filter,setFilter]=useState('');
  const selected=rows.filter(r=>!filter||filter===r.status);
  return <>
    <label>Edition line status<select aria-label="Edition line status" value={filter} onChange={e=>setFilter(e.target.value)}>
      <option value="">All lines</option>{Object.entries(statuses).map(([k,label])=><option key={k} value={k}>{label}</option>)}
    </select></label>
    {!selected.length&&<p>No lines match this view.</p>}
    {selected.map(row=>{
      const line=row.after??row.before;
      const fields=Object.keys(editionFields).filter(k=>row.before?.[k]!==undefined||row.after?.[k]!==undefined);
      return <article key={row.key} aria-label={'Edition line '+scopeLineLabel(line)}>
        <h5>{scopeLineLabel(line)}</h5><strong>{statuses[row.status]}</strong>
        {row.changedFields.length>0&&<p>Changed fields · {row.changedFields.map(k=>editionFields[k]).join(', ')}</p>}
        <div className="bulk-preview-scroll"><table><caption>{scopeLineLabel(line)} source facts</caption>
          <thead><tr><th scope="col">Source fact</th><th scope="col">Earlier edition</th><th scope="col">Later edition</th></tr></thead>
          <tbody>{fields.map(field=><tr key={field}><th scope="row">{editionFields[field]}</th>
            <td><Value line={row.before} {...{field,claim,api,ctx,onFailure}}/></td>
            <td><Value line={row.after} {...{field,claim,api,ctx,onFailure}}/></td></tr>)}</tbody>
        </table></div>
      </article>;
    })}
  </>;
}
export default function EstimateEditionComparison({api,ctx,claim,kind,path,latest,history,loadHistory,historyBusy,onFailure}){
  const [opened,setOpened]=useState(false),[earlier,setEarlier]=useState(String(latest-1)),[later,setLater]=useState(String(latest));
  const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),active=useRef(null);
  useEffect(()=>()=>{active.current?.abort();},[api,path]);
  function select(set,value){set(value);setError('');setResult(null);}
  async function compare(event){
    event.preventDefault();if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');setResult(null);
    try{
      const [from,to]=editionPair(earlier,later,latest);
      const url=path+'/compare-revisions?'+new URLSearchParams({fromRevision:String(from),toRevision:String(to)});
      const data=await api.request(url,{signal:ctrl.signal});
      if(!validEditionComparison(data,claim,kind,from,to))throw Error('The selected source editions could not be verified.');
      if(!ctrl.signal.aborted)setResult(data);
    }catch(err){
      if(!ctrl.signal.aborted){setError(err.message||'Unable to compare these source editions.');if(err.status===401||err.status===403)onFailure?.(err);}
    }finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  if(!opened)return <button type="button" className="button secondary" onClick={()=>setOpened(true)}>Compare source editions</button>;
  return <section aria-label="Source edition comparison"><h4>Source edition comparison</h4>
    <form className="protected-form" onSubmit={compare}><fieldset disabled={busy}><legend>Compare saved revisions</legend>
      <label>Earlier revision<input type="number" min="1" max={latest-1} step="1" required value={earlier} onChange={e=>select(setEarlier,e.target.value)}/></label>
      <label>Later revision<input type="number" min="2" max={latest} step="1" required value={later} onChange={e=>select(setLater,e.target.value)}/></label>
      <button className="button primary">Compare selected revisions</button>
    </fieldset></form>
    {history&&<ul>{history.items.map(e=><li key={e.sha256}>Revision {e.revision} · {e.sourceReference} · {e.estimateDate}
      {' '}<button type="button" className="text-button" disabled={busy||e.revision===latest}
        onClick={()=>select(setEarlier,String(e.revision))}>Use revision {e.revision} as earlier</button>
      {' '}<button type="button" className="text-button" disabled={busy||e.revision===1}
        onClick={()=>select(setLater,String(e.revision))}>Use revision {e.revision} as later</button></li>)}</ul>}
    {(!history||history.nextBeforeRevision)&&<button type="button" className="button secondary" disabled={busy||historyBusy}
      onClick={loadHistory}>{history?'Load more source revisions':'Browse source revisions'}</button>}
    {busy&&<p role="status">Loading source editions…</p>}{error&&<p role="alert">{error}</p>}
    {result&&<>
      <p>Earlier edition · revision {result.from.revision} · {result.from.sourceReference} · {result.from.estimateDate} · {signedDollars(result.fromSubtotalCents)}</p>
      <p>Later edition · revision {result.to.revision} · {result.to.sourceReference} · {result.to.estimateDate} · {signedDollars(result.toSubtotalCents)}</p>
      <p>Edition subtotal difference {signedDollars(result.differenceCents)}</p>
      <details><summary>Edition checksums</summary><p>Earlier {result.from.sha256}</p><p>Later {result.to.sha256}</p></details>
      <EditionLines key={result.from.sha256+result.to.sha256} rows={result.lines} {...{claim,api,ctx,onFailure}}/>
    </>}
  </section>;
}
