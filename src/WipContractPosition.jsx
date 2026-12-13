import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {MeasurementEdition} from './WipEarnedWorkMeasurement.jsx';
import {BillingEdition} from './WipBillingReconciliation.jsx';
import {SavedPriceBridge} from './WipApprovedPriceBridge.jsx';
import {AcceptanceFacts} from './WipObligationAcceptances.jsx';
import {positionCommand,positionPath,positionStates,validPositionEvent,validPositionView} from './lib/wip-contract-position.mjs';
import {validAcceptanceEvent} from './lib/wip-obligation-acceptance.mjs';
import {validMeasurementEvent} from './lib/wip-earned-work-measurement.mjs';
import {validBillings} from './lib/wip-billing-reconciliation.mjs';
import {authenticBridge} from './lib/wip-price-bridge.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import WipExternalControlComparison from './WipExternalControlComparison.jsx';
import WipPeriodRollforward from './WipPeriodRollforward.jsx';
import WipCutoffClose from './WipCutoffClose.jsx';

function PositionFacts({api,ctx,job,cutoff,onFailure,basis:v}){
  const path=positionPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[proof,setProof]=useState(null),a=v.amounts;
  async function open(s,kind,pin){
    const out=await api.request(pin.apiPath,{signal:s}),e=out.event;
    if(out.restricted&&e===null){if(!s.aborted)setProof({restricted:true});return;}
    const ok=kind==='measurement'?await validMeasurementEvent(e,job)&&e.decision==='accept'&&e.data.earnedCents===a.earnedCents:
      kind==='billing'?await validBillings(e,job,cutoff)&&e.totals.grossBilledCents===a.grossBilledCents&&e.totals.retainedIncludedCents===a.retainedIncludedCents:
      kind==='acceptance'?await validAcceptanceEvent(e,job)&&e.decision==='verify'&&e.obligation.code===pin.code&&e.allocatedCents===pin.allocatedCents:await authenticBridge(e,job,cutoff);
    if(!ok||!same(eventPin(e),eventPin(pin)))throw Error('The position source differs from its retained edition.');if(!s.aborted)setProof({kind,e});
  }
  return <><dl><dt>Accepted earned work</dt><dd>{signedDollars(a.earnedCents)}</dd><dt>Gross billed</dt><dd>{signedDollars(a.grossBilledCents)}</dd><dt>Retainage included in gross</dt><dd>{signedDollars(a.retainedIncludedCents)}</dd>
    <dt>Earned less gross billed</dt><dd>{signedDollars(a.positionCents)}</dd><dt>Overbilled</dt><dd>{signedDollars(a.overbilledCents)}</dd><dt>Underbilled</dt><dd>{signedDollars(a.underbilledCents)}</dd></dl>
    <p>{v.method==='cost_to_cost'?'Cost to cost':'Customer acceptance by obligation'} · Assignment edition {v.earned.assignment.revision} · Price edition {v.earned.price.revision}</p>
    {v.earned.measurement&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'measurement',v.earned.measurement))}>Open position measurement</button>}
    {v.earned.acceptances.map(p=><button key={p.id} type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'acceptance',p))}>Open accepted obligation {p.code} · {signedDollars(p.allocatedCents)}</button>)}
    <button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'billing',v.billing))}>Open position billing reconciliation</button>
    <button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'price',v.earned.price))}>Open position signed price</button>
    {op.error&&<p role="alert">{op.error}</p>}{proof?.restricted&&<p>Additional access is required to open this original source.</p>}
    {proof?.kind==='measurement'&&<section aria-label="Position measurement source"><MeasurementEdition {...{api,ctx,job,onFailure}} event={proof.e}/></section>}
    {proof?.kind==='billing'&&<section aria-label="Position billing source"><BillingEdition {...{api,ctx,job,cutoff,onFailure}} event={proof.e}/></section>}
    {proof?.kind==='acceptance'&&<section aria-label="Position acceptance source"><AcceptanceFacts {...{api,ctx,job,onFailure}} event={proof.e}/></section>}
    {proof?.kind==='price'&&<section aria-label="Position price source"><SavedPriceBridge {...{api,ctx,job,cutoff,onFailure}} event={proof.e}/></section>}</>;
}
export function PositionEdition({api,ctx,job,cutoff,onFailure,event:e}){
  return <article aria-label={'Contract position edition '+e.revision}><h6>Contract position edition {e.revision}</h6><p>{e.decision==='accept'?'Accepted':e.decision==='return'?'Returned':'Prepared'} · {e.actor} · {e.createdAt}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{e.reason}</p>{e.target&&<p>Original preparation · Edition {e.target.revision} · <code>{e.target.sha256}</code></p>}<PositionFacts {...{api,ctx,job,cutoff,onFailure}} basis={e.candidate}/>
    <p>Position SHA-256 <code>{e.sha256}</code></p></article>;
}
export default function WipContractPosition({api,ctx,job,cutoff,onFailure}){
  const path=positionPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[reason,setReason]=useState(''),[n,setN]=useState('1'),[old,setOld]=useState(null);
  async function load(s){const v=await api.request(path,{signal:s});if(!await validPositionView(v,job,cutoff))throw Error('The contract position, accepted earning and gross billing sources could not be verified.');
    if(!s.aborted){setR(v);setReason('');setN(String(v.revision||1));setOld(null);}}
  async function history(s,rev,pin){const v=await api.request(path+'/revisions/'+rev,{signal:s});
    if(!(v.restricted&&v.event===null)&&(!await validPositionEvent(v.event,job,cutoff)||v.event.revision!==rev||pin&&!same(eventPin(pin),eventPin(v.event))))throw Error('The original contract position or source references could not be verified.');if(!s.aborted)setOld(v);}
  function save(evt){evt.preventDefault();const decision=evt.nativeEvent.submitter?.value;op.commit(()=>positionCommand(r,decision,reason),(v,c)=>{const e=v.event;return validPin(e)&&e.jobId===job.id&&e.cutoff===cutoff&&
    e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.action===c.action&&e.reason===c.reason&&(c.action==='prepare_position'?e.candidate?.sha256===c.candidateSha256:e.target?.sha256===c.targetSha256&&e.decision===c.decision);},(_,s)=>load(s),load);}
  return <section aria-label="Contract position"><h5>Contract position</h5><button type="button" className="button secondary" disabled={op.locked} onClick={()=>op.run(load)}>{r?'Refresh contract position':'Open contract position'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<>{r.candidate?<section aria-label="Current contract position"><h6>Current contract position</h6><PositionFacts key={r.candidate.sha256} {...{api,ctx,job,cutoff,onFailure}} basis={r.candidate}/></section>:<p>{positionStates[r.state]}</p>}
      <WipExternalControlComparison {...{api,ctx,job,cutoff,onFailure}}/>
      <WipPeriodRollforward {...{api,ctx,job,cutoff,onFailure}}/>
      <WipCutoffClose {...{api,ctx,job,cutoff,onFailure}}/>
      {r.accepted&&<p>Accepted position · {signedDollars(r.accepted.candidate.amounts.positionCents)} · <button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>history(s,r.accepted.revision,r.accepted))}>Open accepted position edition {r.accepted.revision}</button></p>}
      {r.pending&&<section aria-label="Pending contract position"><p>Awaiting independent review · {r.pending.actor} · {r.pending.reason}</p><button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>history(s,r.pending.revision,r.pending))}>Open prepared position edition {r.pending.revision}</button>
        {r.pending.candidate.sha256!==r.candidate?.sha256&&<p>The sources have changed. Return the saved preparation before preparing a successor.</p>}</section>}
      {(r.canPrepare||r.canReview)&&<form className="protected-form" onSubmit={save}><label>{r.canReview?'Position review reason':'Position preparation reason'}<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        {r.canReview?<>{r.canAccept&&<button className="button primary" value="accept" disabled={op.busy}>Accept contract position</button>}<button className="button secondary" value="return" disabled={op.busy}>Return contract position</button></>:<button className="button primary" value="prepare" disabled={op.busy}>Prepare contract position</button>}</form>}
      {r.revision>0&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();op.run(s=>history(s,Number(n)));}}><label>Position edition<input type="number" min={1} max={r.revision} required value={n} onChange={e=>setN(e.target.value)}/></label>
        <button className="text-button" disabled={op.locked}>Open historical contract position</button></form>}
      {old?.restricted&&<p>Additional access is required to inspect this original position.</p>}{old?.event&&<section aria-label="Historical contract position"><PositionEdition {...{api,ctx,job,cutoff,onFailure}} event={old.event}/></section>}</>}</section>;
}
