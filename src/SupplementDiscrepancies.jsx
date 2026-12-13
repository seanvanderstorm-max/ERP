import React,{useEffect,useRef,useState} from 'react';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {reviewReasonLabels} from './lib/claim-scope-discrepancies.mjs';
import {validPackageDiscrepancies} from './lib/supplement-discrepancies.mjs';
import {SourceFacts} from './ScopeComparison.jsx';

function WorksheetSource({label,pin,line,api,ctx,claimId,onFailure}){
  return <section aria-label={label}><h6>{label}</h6>
    <p>{pin.sourceReference} · revision {pin.revision} · {pin.estimateDate}</p>
    <div><SourceFacts {...{line,api,ctx,claimId,onFailure}}/></div>
    <details><summary>Source checksum</summary><code>{pin.sha256}</code></details>
  </section>;
}
export default function SupplementDiscrepancies({report,sourceSha256,edition,api,ctx,onFailure}){
  const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(null);
  useEffect(()=>()=>{active.current?.abort();},[api,sourceSha256,edition?.revision]);
  async function load(){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{
      const params=new URLSearchParams({sourceSha256});if(edition)params.set('editionRevision',String(edition.revision));
      const result=await api.request('/v1/supplements/'+encodeURIComponent(report.supplement.id)+'/package-preview/discrepancies?'+params,{signal:ctrl.signal});
      if(!validPackageDiscrepancies(result,report,sourceSha256,edition))throw Error('The discrepancy evidence does not match the selected package.');
      if(!ctrl.signal.aborted)setData(result);
    }catch(e){
      if(!ctrl.signal.aborted){setData(null);setError(e.status===409?'The package changed. Refresh the preview to see its current discrepancy evidence.':e.message);
        if(e.status===401||e.status===403)onFailure?.(e);}
    }finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  return <section aria-label="Reviewed discrepancy evidence"><h5>Reviewed discrepancy evidence</h5>
    <button type="button" className="button secondary" disabled={busy} onClick={load}>{data?'Refresh discrepancy evidence':'Show reviewed discrepancy evidence'}</button>
    {busy&&<p role="status">Loading reviewed discrepancy evidence…</p>}{error&&<p role="alert">{error}</p>}
    {data&&!data.items.length&&<p>This package has no active reviewed discrepancy lines.</p>}
    {data?.items.map(item=><article key={item.key} aria-label={'Package discrepancy '+scopeLineLabel(item.line)}>
      <h5>{scopeLineLabel(item.line)}</h5><p>Worksheet revision {item.worksheet.revision} · Difference {signedDollars(item.line.differenceCents)}</p>
      <p>Review reasons · {item.reviewReasons.map(r=>reviewReasonLabels[r]).join(', ')}</p>
      <p>Reviewer note · {item.line.note}</p>
      <WorksheetSource label="Carrier worksheet source" pin={item.carrierSource} line={item.line.carrier} claimId={report.claim.id} {...{api,ctx,onFailure}}/>
      <WorksheetSource label="Contractor worksheet source" pin={item.contractorSource} line={item.line.contractor} claimId={report.claim.id} {...{api,ctx,onFailure}}/>
    </article>)}
  </section>;
}
