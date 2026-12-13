import React,{useState} from 'react';
import {PriceSourceFacts,readPriceSource} from './PriceSourceFacts.jsx';
import {PendingPriceComparison} from './WipPendingChanges.jsx';
import WipPriceEffectiveDates from './WipPriceEffectiveDates.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {authenticBridge,authenticPreview,bridgeCommand,bridgePath,signedCents} from './lib/wip-price-bridge.mjs';
import {authenticJobBase} from './lib/wip-contract-facts.mjs';
import {digest,eventPin,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

function BridgeFigures({v}){
  return <dl><dt>Opening signed contract price</dt><dd>{signedDollars(v.openingCents)}</dd>
    <dt>Customer-authorized changes</dt><dd>{signedDollars(v.changeTotalCents)}</dd>
    <dt>Closing approved contract price</dt><dd>{signedDollars(v.closingCents)}</dd></dl>;
}
function validSummary(v){return validPin(v)&&signedCents(v.openingCents)&&signedCents(v.changeTotalCents)&&signedCents(v.closingCents)&&BigInt(v.openingCents)+BigInt(v.changeTotalCents)===BigInt(v.closingCents);}
function BridgeContents({api,ctx,job,cutoff,preview:p,onFailure}){
  const action=useAmendmentAction({api,ctx,path:bridgePath(job,cutoff),onFailure}),[selected,setSelected]=useState(null);
  async function openBase(signal){
    const r=await api.request(p.base.apiPath,{signal});if(!await authenticJobBase(r?.base,job)||r.base.status!=='verified'||!same(eventPin(r.base),eventPin(p.base))||
      r.base.originalAmountCents!==p.openingCents)throw Error('The original signed contract differs from this price bridge.');
    if(!signal.aborted)setSelected({base:r.base});
  }
  async function openSource(signal,row){const data=await readPriceSource(api,job,row,signal);if(!signal.aborted)setSelected(data);}
  return <><BridgeFigures v={p}/>
    {(p.jobScope==='restricted'||p.claimScope==='restricted')&&<p role="status">This price bridge has incomplete source coverage. {p.jobScope==='restricted'?'Private signed job changes may be unavailable. ':''}{p.claimScope==='restricted'?'Some claim amendment evidence is unavailable.':''}</p>}
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(openBase)}>Open original signed contract</button>
    <p>{p.base.contractReference} · Signed {p.base.signedDate}</p>
    {p.changes.length>0&&<table><caption>Customer-authorized signed changes</caption><thead><tr><th>Change</th><th>Source</th><th>Signed</th><th>Effective</th><th>Authorized amount</th></tr></thead>
      <tbody>{p.changes.map(s=><tr key={s.sourceKind+s.changeId}><th scope="row"><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(signal=>openSource(signal,s))}>
        Open signed source {s.reference}</button></th><td>{s.sourceKind==='claim_amendment'?'Signed claim amendment':'Signed job change'}</td><td>{s.signedDate}</td><td>{s.effectiveDate}</td><td>{signedDollars(s.amountCents)}</td></tr>)}</tbody></table>}
    {!p.changes.length&&<p>No qualifying signed changes in the sources visible for this cutoff.</p>}
    {p.otherBaseSources.length>0&&<section aria-label="Changes on a different signed base"><h6>Changes on a different signed base</h6><p>These amounts are excluded from this bridge.</p>
      <ul>{p.otherBaseSources.map(s=><li key={s.sha256}><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(signal=>openSource(signal,s))}>Open signed source {s.reference}</button>
        {' · '}{signedDollars(s.amountCents)} · Base SHA-256 <code>{s.baseSha256}</code></li>)}</ul></section>}
    {p.conflicts.map((c,i)=><section key={i} aria-label="Conflicting signed evidence"><h6>Conflicting signed evidence</h6><p>{c.reason}</p>
      <ul>{(c.sources??[]).map(s=><li key={s.sha256}><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(signal=>openSource(signal,s))}>
        Open signed source {s.reference}</button> · {signedDollars(s.amountCents)} · Effective {s.effectiveDate}</li>)}</ul><code>{c.instrumentSha256}</code></section>)}
    {p.excludedDuplicates.map((d,i)=><p key={i}>Duplicate source excluded · <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(signal=>openSource(signal,d.duplicate))}>
      Open duplicate source {d.duplicate.reference}</button> · Counted source {d.counted.reference} · <code>{d.instrumentSha256}</code></p>)}
    {action.error&&<p role="alert">{action.error}</p>}
    {selected&&<PriceSourceFacts {...{api,ctx,job,selected}}/>}</>;
}
function Saved({api,ctx,job,cutoff,event:e,onFailure}){
  return <section aria-label={'Saved price bridge edition '+e.revision}><h6>Saved price bridge edition {e.revision}</h6>
    <p>Recorded by {e.actor} · {e.createdAt}{e.reason?' · '+e.reason:''}</p><BridgeContents {...{api,ctx,job,cutoff,onFailure}} preview={e.data}/>
    <p>Price bridge SHA-256 <code>{e.sha256}</code></p></section>;
}
export {Saved as SavedPriceBridge};
export default function WipApprovedPriceBridge({api,ctx,job,cutoff,onFailure}){
  const path=bridgePath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[report,setReport]=useState(null),[reason,setReason]=useState('');
  const [revision,setRevision]=useState('1'),[old,setOld]=useState(null);
  async function open(signal){
    const r=await api.request(path,{signal});
    if(r?.jobId!==job.id||r.cutoff!==cutoff||r.financialEffect!=='none'||!Number.isSafeInteger(r.revision)||r.revision<0||(r.revision===0?r.sha256!==null:!digest(r.sha256))||
      typeof r.canSave!=='boolean'||typeof r.latestRestricted!=='boolean'||r.latestRestricted&&r.latest!==null||
      !r.latestRestricted&&Boolean(r.latest)!==Boolean(r.revision)||r.latest!==null&&(!await authenticBridge(r.latest,job,cutoff)||r.latest.revision!==r.revision||r.latest.sha256!==r.sha256)||
      r.latestSummary!=null&&!validSummary(r.latestSummary)||r.assignment!==null&&!validPin(r.assignment)||r.preview!==null&&(!await authenticPreview(r.preview,job)||!r.assignment||!same(eventPin(r.preview.assignment),eventPin(r.assignment)))||
      r.canSave&&(!r.preview||r.preview.conflicts.length))throw Error('The approved contract price and its signed changes could not be verified.');
    if(!signal.aborted){setReport(r);setOld(null);setReason('');setRevision(String(r.revision||1));}
  }
  async function historical(signal){
    const n=Number(revision);if(!Number.isSafeInteger(n)||n<1||n>report.revision)throw Error('Choose a saved bridge edition.');
    const r=await api.request(path+'/revisions/'+n,{signal});
    if(r?.restricted===true){if(r.event!==null||r.summary!==null&&(!validSummary(r.summary)||r.summary.revision!==n))throw Error('The restricted bridge summary could not be verified.');}
    else if(!await authenticBridge(r?.event,job,cutoff)||r.event.revision!==n)throw Error('The historical approved price bridge could not be verified.');
    if(!signal.aborted)setOld(r);
  }
  function submit(e){e.preventDefault();action.commit(()=>bridgeCommand(report,reason),(r,c)=>{
    const v=r?.event;return validPin(v)&&v.jobId===job.id&&v.cutoff===cutoff&&v.action===c.action&&v.revision===c.expectedRevision+1&&v.previousSha256===c.expectedSha256&&
      v.data?.sha256===c.previewSha256&&v.data.assignment?.sha256===c.assignmentSha256;
  },(_,s)=>open(s),open);}
  return <section aria-label="Approved price bridge"><h5>Approved price bridge</h5>
    <button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(open)}>{report?'Refresh approved price bridge':'Open approved price bridge'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{report&&<>
      {!report.preview&&<p>A visible assigned contract and policy are required to prepare the price bridge.</p>}
      <PendingPriceComparison {...{api,ctx,job,cutoff,onFailure}}/>
      <WipPriceEffectiveDates {...{api,ctx,job,cutoff,onFailure}} SavedBridge={Saved}/>
      {report.preview&&<section aria-label="Price bridge preview"><h6>Price bridge preview · {cutoff}</h6><BridgeContents key={report.preview.sha256} {...{api,ctx,job,cutoff,onFailure}} preview={report.preview}/></section>}
      {report.canSave&&<form className="protected-form" onSubmit={submit}>{report.revision>0&&<label>Price bridge revision reason<input maxLength={500} required value={reason} onChange={e=>setReason(e.target.value)} disabled={action.locked}/></label>}
        <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact price bridge':'Save approved price bridge'}</button></form>}
      {report.latest&&<Saved key={report.latest.sha256} {...{api,ctx,job,cutoff,onFailure}} event={report.latest}/>}
      {report.latestRestricted&&<><p>Access to additional signed sources is required to open all details of the saved edition.</p>{report.latestSummary&&<BridgeFigures v={report.latestSummary}/>}</>}
      {report.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(historical);}}><label>Price bridge edition to open<input type="number" min="1" max={report.revision} required value={revision}
        onChange={e=>{setRevision(e.target.value);setOld(null);}}/></label><button className="text-button" disabled={action.locked}>Open bridge edition</button></form>}
      {old&&<section aria-label="Historical approved price bridge"><h6>Historical approved price bridge</h6>{old.event?<Saved {...{api,ctx,job,cutoff,onFailure}} event={old.event}/>:
        <><p>Source access is restricted for this edition.</p>{old.summary&&<BridgeFigures v={old.summary}/>}</>}</section>}</>}</section>;
}
