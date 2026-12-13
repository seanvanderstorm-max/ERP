import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {measurementCommand,measurementPath,validMeasurementEvent,validMeasurementView} from './lib/wip-earned-work-measurement.mjs';
import {displayBasisPoints} from './lib/wip-forecast-cost-basis.mjs';
import {authenticBridge} from './lib/wip-price-bridge.mjs';
import {validForecast} from './lib/wip-forecast.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {ForecastFacts} from './WipWorkpaperForecast.jsx';
import {SavedPriceBridge} from './WipApprovedPriceBridge.jsx';
import WipCompletionCeiling,{CeilingEdition} from './WipCompletionCeiling.jsx';
import {validCeilingEvent} from './lib/wip-completion-ceiling.mjs';

const money=n=>n===null?'Unavailable':signedDollars(n);
const statusWords={prepare_measurement:'Prepared',accept:'Accepted',return:'Returned'};
function MeasurementFacts({api,ctx,job,onFailure,basis:v}){
  const day=v.position.cutoff,path=measurementPath(job,day),action=useAmendmentAction({api,ctx,path,onFailure}),[proof,setProof]=useState(null);
  async function open(signal,kind){
    const pin=kind==='prior'?v.prior:kind==='ceiling'?v.ceiling:v.position[kind],out=await api.request(pin.apiPath,{signal}),e=out.event;
    if(out.restricted&&e===null){if(!signal.aborted)setProof({restricted:true});return;}
    const ok=kind==='price'?await authenticBridge(e,job,day)&&e.data.closingCents===v.position.priceCents:
      kind==='forecast'?await validForecast(e,job,day)&&e.totals.eligibleActualCents===v.eligibleActualCents&&e.totals.eligibleForecastCents===v.eligibleForecastCents:
      kind==='ceiling'?await validCeilingEvent(e,job,day)&&e.decision===v.ceiling.decision&&e.data.position.forecast.sha256===v.position.forecast.sha256&&e.data.position.price.sha256===v.position.price.sha256:
      await validMeasurementEvent(e,job)&&e.decision==='accept'&&e.data.earnedCents===v.priorEarnedCents;
    if(!ok||!same(eventPin(e),eventPin(pin)))throw Error('The source differs from the retained measurement edition.');
    if(!signal.aborted)setProof({kind,e});
  }
  return <><dl><dt>Signed price</dt><dd>{money(v.position.priceCents)}</dd><dt>Eligible actual cost</dt><dd>{money(v.eligibleActualCents)}</dd>
    <dt>Eligible forecast cost</dt><dd>{money(v.eligibleForecastCents)}</dd><dt>Calculated progress</dt><dd>{displayBasisPoints(v.rawProgressBasisPoints)}</dd>
    <dt>Earned work</dt><dd>{money(v.earnedCents)}</dd><dt>Previously accepted earned work</dt><dd>{money(v.priorEarnedCents)}</dd>
    <dt>Measurement adjustment</dt><dd>{money(v.adjustmentCents)}</dd></dl>
    {v.status==='ceiling_review_required'&&<p>Uncapped earned calculation {money(v.rawEarnedCents)} · Completion ceiling review required</p>}
    {v.ceiling&&<><p>Uncapped earned work {money(v.rawEarnedCents)} · {v.ceiling.decision==='apply_contract_ceiling'?'Signed contract ceiling applied':'Forecast revision requested'}</p>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'ceiling'))}>{v.ceiling.decision==='apply_contract_ceiling'?'Open applied ceiling decision':'Open forecast revision decision'}</button></>}
    <p>{v.policy.name} · Price edition {v.position.price.revision} · Forecast edition {v.position.forecast.revision}</p>
    {v.exceptions.length>0&&<ul aria-label="Measurement exceptions">{v.exceptions.map(item=><li key={item.code}>{item.message}</li>)}</ul>}
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'price'))}>Open measured price edition</button>
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'forecast'))}>Open measured forecast edition</button>
    {v.prior&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'prior'))}>Open previous accepted measurement</button>}
    {action.error&&<p role="alert">{action.error}</p>}{proof?.restricted&&<p>Additional source access is required to open this edition.</p>}
    {proof?.kind==='price'&&<section aria-label="Measured price edition"><SavedPriceBridge {...{api,ctx,job,onFailure}} cutoff={day} event={proof.e}/></section>}
    {proof?.kind==='forecast'&&<section aria-label="Measured forecast edition"><ForecastFacts {...{api,ctx,job,onFailure}} cutoff={day} event={proof.e}/></section>}
    {proof?.kind==='ceiling'&&<CeilingEdition {...{api,ctx,job,onFailure}} cutoff={day} event={proof.e}/>}
    {proof?.kind==='prior'&&<section aria-label="Previous accepted measurement"><MeasurementEdition {...{api,ctx,job,onFailure}} event={proof.e}/></section>}</>;
}
export function MeasurementEdition({api,ctx,job,onFailure,event:e}){
  return <article aria-label={'Measurement edition '+e.revision}><h6>Measurement edition {e.revision}</h6><p>{statusWords[e.decision??e.action]} · {e.actor} · {e.createdAt} · Cutoff {e.cutoff}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{e.reason}</p>{e.target&&<p>Prepared edition {e.target.revision} · <code>{e.target.sha256}</code></p>}
    <MeasurementFacts {...{api,ctx,job,onFailure}} basis={e.data}/><p>Measurement SHA-256 <code>{e.sha256}</code></p></article>;
}
const missing={missing_basis:'Save a signed price and a cost forecast for this cutoff.',incompatible_basis:'The saved price and cost forecast use different cutoff assignments.',restricted:'Additional source access is required to assess this cutoff.'};
export default function WipEarnedWorkMeasurement({api,ctx,job,cutoff,onFailure}){
  const path=measurementPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure});
  const [r,setR]=useState(null),[reason,setReason]=useState(''),[revision,setRevision]=useState('1'),[old,setOld]=useState(null);
  async function load(signal){const v=await api.request(path,{signal});if(!await validMeasurementView(v,job,cutoff))throw Error('The earned work measurement and its approved sources could not be verified.');
    if(!signal.aborted){setR(v);setReason('');setRevision(String(v.revision||1));setOld(null);}}
  async function history(signal,n,expected){
    const v=await api.request(path+'/revisions/'+n,{signal});
    if(!(v.restricted&&v.event===null)&&(!await validMeasurementEvent(v.event,job)||v.event.revision!==n||expected&&!same(eventPin(expected),eventPin(v.event))))throw Error('The historical measurement edition could not be verified.');
    if(!signal.aborted)setOld(v);
  }
  function submit(evt){evt.preventDefault();const decision=evt.nativeEvent.submitter?.value;
    action.commit(()=>measurementCommand(r,decision,reason),(v,c)=>{const e=v.event;return validPin(e)&&e.jobId===job.id&&e.cutoff===cutoff&&e.revision===c.expectedRevision+1&&
      e.previousSha256===c.expectedSha256&&e.action===c.action&&e.reason===c.reason&&(c.action==='prepare_measurement'?e.data.sha256===c.candidateSha256:e.decision===c.decision&&e.target?.sha256===c.targetSha256);},
    async(_,s)=>load(s),load);}
  return <section aria-label="Earned work measurement"><h5>Earned work measurement</h5><button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(load)}>{r?'Refresh earned work measurement':'Open earned work measurement'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<>{!r.candidate&&<p>{missing[r.candidateState]}</p>}
      {r.candidate&&<section aria-label="Current earned work calculation"><h6>Current calculation</h6><MeasurementFacts key={r.candidate.sha256} {...{api,ctx,job,onFailure}} basis={r.candidate}/></section>}
      <WipCompletionCeiling {...{api,ctx,job,cutoff,onFailure}} refreshMeasurement={load}/>
      {r.accepted&&<p>Last accepted measurement · Edition {r.accepted.revision} · {money(r.accepted.data.earnedCents)}</p>}
      {r.pending&&<section aria-label="Pending measurement"><p>Awaiting independent review · Edition {r.pending.revision} · {r.pending.actor} · {money(r.pending.data.earnedCents)}</p><p>{r.pending.reason}</p>
        {r.candidate?.sha256!==r.pending.data.sha256&&<p>The sources have changed since preparation. Return this edition before preparing a new measurement.</p>}</section>}
      {(r.canPrepare||r.canReview)&&<form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><label>{r.canReview?'Measurement review reason':'Measurement preparation reason'}
        <textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label></fieldset>
        {r.canReview?<>{r.canAccept&&<button className="button primary" disabled={action.busy} value="accept">Accept earned work measurement</button>}
          <button className="button secondary" disabled={action.busy} value="return">Return earned work measurement</button></>:<button className="button primary" disabled={action.busy} value="prepare">Prepare earned work measurement</button>}</form>}
      {r.items.length>0&&<ul aria-label="Measurement history">{r.items.map(e=><li key={e.id}>{statusWords[e.decision??e.action]} · {money(e.data.earnedCents)} · {e.actor} · <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>history(s,e.revision,e))}>Open measurement event {e.revision}</button></li>)}</ul>}
      {r.revision>0&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();action.run(s=>history(s,Number(revision)));}}><label>Measurement event edition<input required type="number" min={1} max={r.revision} value={revision} onChange={e=>setRevision(e.target.value)}/></label><button className="text-button" disabled={action.locked}>Open historical measurement</button></form>}
      {old?.restricted&&<p>The original measurement sources require additional access.</p>}
      {old?.event&&<section aria-label="Historical earned work measurement"><MeasurementEdition {...{api,ctx,job,onFailure}} event={old.event}/></section>}</>}</section>;
}
