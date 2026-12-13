import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {ceilingCommand,ceilingDecisions,validCeilingEvent,validCeilingView} from './lib/wip-completion-ceiling.mjs';
import {ceilingPath} from './lib/wip-earned-work-measurement.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {displayBasisPoints} from './lib/wip-forecast-cost-basis.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {authenticBridge} from './lib/wip-price-bridge.mjs';
import {validForecast} from './lib/wip-forecast.mjs';
import {ForecastFacts} from './WipWorkpaperForecast.jsx';
import {SavedPriceBridge} from './WipApprovedPriceBridge.jsx';

function CeilingBasis({api,ctx,job,cutoff,onFailure,basis:v}){
  const path=ceilingPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[proof,setProof]=useState(null);
  async function open(signal,kind){
    const p=v.position[kind],response=await api.request(p.apiPath,{signal}),e=response.event;
    if(response.restricted&&e===null){if(!signal.aborted)setProof({restricted:true});return;}
    if(!(kind==='price'?await authenticBridge(e,job,cutoff)&&e.data.closingCents===v.ceilingCents:await validForecast(e,job,cutoff)&&e.totals.eligibleActualCents===v.eligibleActualCents&&e.totals.eligibleForecastCents===v.eligibleForecastCents)||
      !same(eventPin(p),eventPin(e)))throw Error('The price or forecast differs from the reviewed ceiling source.');if(!signal.aborted)setProof({kind,e});
  }
  return <><dl><dt>Eligible actual cost</dt><dd>{signedDollars(v.eligibleActualCents)}</dd><dt>Eligible forecast cost</dt><dd>{signedDollars(v.eligibleForecastCents)}</dd>
    <dt>Excess actual cost</dt><dd>{signedDollars(v.excessActualCents)}</dd><dt>Raw progress</dt><dd>{displayBasisPoints(v.rawProgressBasisPoints)}</dd>
    <dt>Uncapped earned work</dt><dd>{signedDollars(v.rawEarnedCents)}</dd><dt>Signed price ceiling</dt><dd>{signedDollars(v.ceilingCents)}</dd>
    <dt>Earned work above ceiling</dt><dd>{signedDollars(v.excessEarnedCents)}</dd></dl>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'price'))}>Open ceiling price edition</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'forecast'))}>Open ceiling forecast edition</button>
    {action.error&&<p role="alert">{action.error}</p>}{proof?.restricted&&<p>The original source requires additional access.</p>}
    {proof?.kind==='price'&&<SavedPriceBridge {...{api,ctx,job,cutoff,onFailure}} event={proof.e}/>}
    {proof?.kind==='forecast'&&<ForecastFacts {...{api,ctx,job,cutoff,onFailure}} event={proof.e}/>}</>;
}
export function CeilingEdition({api,ctx,job,cutoff,onFailure,event:e}){
  return <article aria-label={'Ceiling decision edition '+e.revision}><h6>Ceiling decision edition {e.revision}</h6><p>{ceilingDecisions[e.decision]} · {e.decisionDate} · {e.actor}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{e.reason}</p><SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.evidence} downloadLabel="Download ceiling decision evidence"/>
    <CeilingBasis {...{api,ctx,job,cutoff,onFailure}} basis={e.data}/><p>Decision SHA-256 <code>{e.sha256}</code></p></article>;
}
const messages={within_ceiling:'Eligible actual cost is within the selected forecast.',unusable_basis:'Resolve the underlying cost or signed price exceptions before reviewing a ceiling.',
  incompatible_basis:'The price and forecast cite different assignments.',missing_basis:'Save the price and forecast first.',restricted:'Additional source access is required.'};
const blank=()=>({decision:'',date:promiseDay(),reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
export default function WipCompletionCeiling({api,ctx,job,cutoff,onFailure,refreshMeasurement}){
  const path=ceilingPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[d,setDraft]=useState(blank),[old,setOld]=useState(null);
  const change=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  async function load(s){const v=await api.request(path,{signal:s});if(!await validCeilingView(v,job,cutoff))throw Error('The completion ceiling, excess amounts and controller decisions could not be verified.');
    if(!s.aborted){setR(v);setOld(null);setDraft(blank());}}
  async function open(s,p){const v=await api.request(path+'/revisions/'+p.revision,{signal:s});if(!await validCeilingEvent(v.event,job,cutoff)||!same(eventPin(p),eventPin(v.event)))throw Error('The historical ceiling decision differs from the recorded edition.');if(!s.aborted)setOld(v.event);}
  function save(evt){evt.preventDefault();action.commit(()=>ceilingCommand(r,d,promiseDay()),(v,c)=>{const e=v.event;return validPin(e)&&e.jobId===job.id&&e.cutoff===cutoff&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&
    e.action===c.action&&e.decision===c.decision&&e.decisionDate===c.decisionDate&&e.reason===c.reason&&e.data?.sha256===c.candidateSha256&&same(e.evidence,c.evidence);},async(_,s)=>{await load(s);await refreshMeasurement?.(s);},load);}
  return <section aria-label="Completion ceiling review"><h6>Completion ceiling review</h6><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(load)}>{r?'Refresh completion ceiling review':'Open completion ceiling review'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<>{!r.candidate&&<p>{messages[r.candidateState]}</p>}{r.candidate&&<CeilingBasis key={r.candidate.sha256} {...{api,ctx,job,cutoff,onFailure}} basis={r.candidate}/>}
      {r.current&&<p>Current ceiling decision · {ceilingDecisions[r.current.decision]} · {r.current.decisionDate} · {r.current.actor}</p>}
      {r.canDecide&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Controller decision on the selected forecast</legend>
        <label>Ceiling decision<select required value={d.decision} onChange={e=>change('decision',e.target.value)}><option value="">Select decision</option>{Object.entries(ceilingDecisions).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
        <label>Ceiling decision date<input type="date" min={cutoff} max={promiseDay()} required value={d.date} onChange={e=>change('date',e.target.value)}/></label>
        <label>Ceiling decision reason<textarea required maxLength={1000} value={d.reason} onChange={e=>change('reason',e.target.value)}/></label>
        <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Ceiling decision evidence"/></fieldset><button className="button primary" disabled={action.busy}>Save completion ceiling decision</button></form>}
      {r.items.length>0&&<ul aria-label="Recorded ceiling decisions">{r.items.map(e=><li key={e.id}>{ceilingDecisions[e.decision]} · {e.decisionDate} · Forecast edition {e.data.position.forecast.revision} · <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,e))}>Open ceiling decision {e.revision}</button></li>)}</ul>}
      {old&&<CeilingEdition {...{api,ctx,job,cutoff,onFailure}} event={old}/>}</>}</section>;
}
