import React,{useEffect,useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {evidenceStatusNames,verifySupplementPackage} from './lib/supplement-package.mjs';
import SupplementPackageEditions from './SupplementPackageEditions.jsx';
import SupplementDiscrepancies from './SupplementDiscrepancies.jsx';

function Package({report:r,sourceSha256,capturedAt,edition,api,ctx,onFailure}){
  const s=r.supplement,c=r.coverage,e=r.evidence,remaining=BigInt(c.remainingRequestedCents);
  return <>
    <p>{r.job.number} · {r.job.name} · {r.claim.carrier} · Claim {r.claim.claimReference}</p>
    <h5>{s.title}</h5><p>{s.status.replaceAll('_',' ')} · Revision {s.revision}{s.reference?' · '+s.reference:''}</p>
    {s.description&&<p>{s.description}</p>}
    <dl>
      <dt>Manually requested</dt><dd>{signedDollars(s.requestedCents)}</dd>
      <dt>Active reviewed lines</dt><dd>{c.activeLinkedCents===null?'No lines linked':signedDollars(c.activeLinkedCents)}</dd>
      <dt>{remaining<0n?'Linked amount above request':'Request remaining to explain'}</dt><dd>{signedDollars(String(remaining<0n?-remaining:remaining))}</dd>
    </dl>
    {c.reversalCount>0&&<p>{signedDollars(c.reversedCents)} released through {c.reversalCount} {c.reversalCount===1?'correction':'corrections'}.</p>}
    {c.activeLines.length>0&&<ul>{c.activeLines.map(l=><li key={l.code}><strong>{scopeLineLabel(l)} · {signedDollars(l.amountCents)}</strong>
      {l.description?' · '+l.description:''} · Worksheet revision {l.worksheetRevision}</li>)}</ul>}
    <SupplementDiscrepancies key={sourceSha256+'-'+(edition?.revision??'preview')} report={r} {...{sourceSha256,edition,api,ctx,onFailure}}/>
    <h5>Supporting evidence</h5>
    {e.count?<><p>{Object.entries(evidenceStatusNames).map(([key,label])=>label+' '+e.statusCounts[key]).join(' · ')}</p>
      {e.items.map(item=><details key={item.id}><summary>{item.title} · {evidenceStatusNames[item.status]}</summary>
        <p>Evidence revision {item.revision} · Supplement revision {item.supplementRevision}{item.sourceStale?' (superseded)':''}</p>
        {item.category&&<p>Category · {item.category}</p>}{item.dueDate&&<p>Follow-up · {item.dueDate}</p>}
        {item.notes&&<p>{item.notes}</p>}<p>Evidence version <code>{item.versionId}</code></p>
      </details>)}</>:<p>No evidence items have been recorded for this supplement.</p>}
    <details><summary>Package sources</summary>
      <p>Job {r.job.id} · revision {r.job.revision}</p>
      <p>Claim {r.claim.id} · revision {r.claim.revision} · version {r.claim.versionId}</p>
      <p>Supplement {s.id} · revision {s.revision} · version {s.versionId}</p>
      <p>Claim used for this supplement · revision {s.claimRevision} · version {s.claimVersionId}{s.sourceStale?' (superseded)':''}</p>
      {c.activeLines.map(l=><p key={l.code}>{scopeLineLabel(l)} · link {l.linkId} (revision {l.linkRevision}) · Worksheet checksum <code className="delivery-hash">{l.worksheetSha256}</code></p>)}
      <p>Captured {new Date(capturedAt).toLocaleString()}</p><p>Package checksum <code className="delivery-hash">{sourceSha256}</code></p>
    </details>
  </>;
}

export default function SupplementPackagePreview({api,ctx,claim,supplement,generation,onFailure,write}){
  const [attempt,setAttempt]=useState(0),[state,setState]=useState(null);
  const key=generation+'-'+attempt;
  useEffect(()=>{
    if(!attempt)return;
    const ctrl=new AbortController();
    async function load(){
      try{
        const preview=await api.request('/v1/supplements/'+encodeURIComponent(supplement.id)+'/package-preview',{signal:ctrl.signal});
        await verifySupplementPackage(preview,claim,supplement);
        if(!ctrl.signal.aborted)setState({key,preview});
      }catch(e){
        if(ctrl.signal.aborted)return;
        setState({key,error:e.message});if(e.status===401||e.status===403)onFailure?.(e);
      }
    }
    load();return ()=>ctrl.abort();
  },[api,attempt,key,claim.id,supplement.id]);
  if(!['jobs:read','claims:read','supplements:read'].every(g=>ctx.grants.includes(g)))return null;
  const current=state?.key===key?state:null,loading=attempt>0&&!current;
  return <section className="card padded" aria-label="Supplement package preview"><h4>Supplement package preview</h4>
    <button className="button secondary" disabled={loading} onClick={()=>setAttempt(n=>n+1)}>{attempt?'Refresh package preview':'Preview supplement package'}</button>
    {loading&&<p role="status">Loading package preview…</p>}{current?.error&&<p role="alert">{current.error}</p>}
    {current?.preview&&<Package {...current.preview} {...{api,ctx,onFailure}}/>}
    {attempt>0&&<SupplementPackageEditions {...{api,ctx,claim,supplement,write,onFailure}} preview={current?.preview}
      refreshPreview={()=>setAttempt(n=>n+1)} PackageView={Package}/>}
  </section>;
}
