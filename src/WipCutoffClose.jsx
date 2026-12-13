import React,{useState} from 'react';
import {PositionEdition} from './WipContractPosition.jsx';
import {ControlEdition} from './WipExternalControlComparison.jsx';
import {RollforwardEdition} from './WipPeriodRollforward.jsx';
import {SavedPriceBridge} from './WipApprovedPriceBridge.jsx';
import {ForecastFacts} from './WipWorkpaperForecast.jsx';
import {MeasurementEdition} from './WipEarnedWorkMeasurement.jsx';
import {AcceptanceFacts} from './WipObligationAcceptances.jsx';
import {BillingEdition} from './WipBillingReconciliation.jsx';
import {ReconcilingItemEdition} from './WipReconcilingItems.jsx';
import {RetainageTreatmentEdition} from './WipCustomerRetainageTreatment.jsx';
import {closeAmounts,closeCommand,closeIssues,closePath,closeStates,validCutoffCloseEvent,validCloseView} from './lib/wip-cutoff-close.mjs';
import {validPositionEvent} from './lib/wip-contract-position.mjs';
import {validControlEvent} from './lib/wip-external-control-comparison.mjs';
import {validRollforward} from './lib/wip-period-rollforward.mjs';
import {authenticBridge} from './lib/wip-price-bridge.mjs';
import {validForecast} from './lib/wip-forecast.mjs';
import {validMeasurementEvent} from './lib/wip-earned-work-measurement.mjs';
import {validAcceptanceEvent} from './lib/wip-obligation-acceptance.mjs';
import {validBillings} from './lib/wip-billing-reconciliation.mjs';
import {validItemEvent} from './lib/wip-reconciling-items.mjs';
import {validTreatment} from './lib/wip-customer-retainage-treatment.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
const sources={
  position:['position',validPositionEvent,PositionEdition],billing:['billing reconciliation',validBillings,BillingEdition],price:['signed price',authenticBridge,SavedPriceBridge],
  forecast:['forecast',validForecast,ForecastFacts],measurement:['earned measurement',validMeasurementEvent,MeasurementEdition],control:['external control',validControlEvent,ControlEdition],
  rollforward:['rollforward',validRollforward,RollforwardEdition],retainage:['retainage treatment',validTreatment,RetainageTreatmentEdition],
  acceptance:['accepted obligation',validAcceptanceEvent,AcceptanceFacts],item:['reconciling item',validItemEvent,ReconcilingItemEdition]};
const actionNames={prepare_close:'Prepared for closing',review_close:'Close review',request_reopen:'Reopening requested',review_reopen:'Reopening review'};
function CloseFacts({api,ctx,job,cutoff,onFailure,basis:v}){
  const op=useAmendmentAction({api,ctx,path:closePath(job,cutoff),onFailure}),[proof,setProof]=useState(null);
  async function open(s,k,p){const r=await api.request(p.apiPath,{signal:s}),e=r.event;
    if(r.restricted&&e===null){if(!s.aborted)setProof({restricted:true});return;}
    if(!await sources[k][1](e,job,cutoff)||!same(eventPin(e),eventPin(p))||
      k==='position'&&(e.decision!=='accept'||!['earnedCents','grossBilledCents','retainedIncludedCents','positionCents'].every(key=>e.candidate.amounts[key]===v.figures[key]))||
      k==='rollforward'&&e.candidate.closing.positionCents!==v.figures.positionCents||
      k==='control'&&(e.decision!=='accept'||e.amounts.normalizedExternalCents!==v.figures.externalControlCents||e.amounts.differenceCents!==v.figures.differenceCents)||
      k==='acceptance'&&(e.obligation.code!==p.code||e.allocatedCents!==p.allocatedCents)||k==='item'&&(e.itemId!==p.itemId||e.status!=='open'||e.differenceCents!==p.differenceCents))
      throw Error('The cutoff source differs from its preserved edition.');
    if(!s.aborted)setProof({k,e});}
  const Source=proof?.k?sources[proof.k][2]:null;
  return <><dl>{Object.entries(closeAmounts).map(([k,l])=><React.Fragment key={k}><dt>{l}</dt><dd>{v.figures[k]===null?'No accepted control':signedDollars(v.figures[k])}</dd></React.Fragment>)}</dl>
    <p>{v.openItems.length} open reconciling {v.openItems.length===1?'item':'items'} · {v.controlStatus==='accepted'?'External control accepted':'External control missing'}</p>
    {Object.entries(sources).filter(([k])=>v[k]?.apiPath).map(([k,[label]])=><button key={k} className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,k,v[k]))}>Open cutoff {label}</button>)}
    {v.acceptances.map(p=><button key={p.id} className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'acceptance',p))}>Open accepted obligation {p.code} · {signedDollars(p.allocatedCents)}</button>)}
    {v.openItems.map(p=><button key={p.itemId} className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'item',p))}>Open reconciling item from {p.originCutoff} · {signedDollars(p.differenceCents)} · Edition {p.revision}</button>)}
    {op.error&&<p role="alert">{op.error}</p>}{proof?.restricted&&<p>Additional access is required for the original cutoff source.</p>}
    {Source&&<section aria-label={'Cutoff '+sources[proof.k][0]+' source'}><Source {...{api,ctx,job,cutoff,onFailure}} event={proof.e}/></section>}</>;
}
export function CutoffCloseEdition({api,ctx,job,cutoff,onFailure,event:e,onOpen}){
  return <article aria-label={'Cutoff close edition '+e.revision}><h6>Cutoff close edition {e.revision}</h6><p>{actionNames[e.action]}{e.decision==='accept'?' · Accepted':e.decision==='return'?' · Returned':''} · {e.actor} · {e.createdAt}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{e.reason}</p>{[['priorClose','Open original frozen cutoff'],['reopen','Open approved reopening'],['target','Open original decision request']].map(([k,label])=>e[k]&&<p key={k}>{onOpen?<button className="text-button" type="button" onClick={()=>onOpen(e[k])}>{label}</button>:label.replace('Open ','')} · Edition {e[k].revision} · <code>{e[k].sha256}</code></p>)}
    <CloseFacts {...{api,ctx,job,cutoff,onFailure}} basis={e.candidate}/><p>Close SHA-256 <code>{e.sha256}</code></p></article>;
}
export default function WipCutoffClose({api,ctx,job,cutoff,onFailure}){
  const props={api,ctx,job,cutoff,onFailure},path=closePath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure});
  const [r,setR]=useState(null),[reason,setReason]=useState(''),[n,setN]=useState('1'),[old,setOld]=useState(null);
  async function load(s){const v=await api.request(path,{signal:s});if(!await validCloseView(v,job,cutoff))throw Error('The cutoff editions, source references and signed figures could not be verified.');
    if(!s.aborted){setR(v);setReason('');setOld(null);setN(String(v.revision||1));}}
  async function history(s,rev,pin){const v=await api.request(path+'/revisions/'+rev,{signal:s});
    if(!(v.restricted&&v.event===null)&&(!await validCutoffCloseEvent(v.event,job,cutoff)||v.event.revision!==rev||pin&&!same(eventPin(pin),eventPin(v.event))))throw Error('The original cutoff edition could not be verified.');if(!s.aborted)setOld(v);}
  const follow=p=>op.run(s=>history(s,p.revision,p));
  function save(evt){evt.preventDefault();const [action,decision]=evt.nativeEvent.submitter.value.split('/');
    op.commit(()=>closeCommand(r,action,decision,reason),(v,c)=>{const e=v.event;return validPin(e)&&e.action===c.action&&e.jobId===job.id&&e.cutoff===cutoff&&e.reason===c.reason&&e.previousSha256===c.expectedSha256&&e.revision===c.expectedRevision+1&&
      (c.candidateSha256?e.candidate?.sha256===c.candidateSha256:e.target?.id===c.targetId&&e.target?.sha256===c.targetSha256)&&(!c.decision||c.decision===e.decision);},(_,s)=>load(s),load);}
  const reopening=r?.pending?.action==='request_reopen',reviewAction=reopening?'review_reopen':'review_close';
  return <section aria-label="Cutoff close"><h6>Cutoff close</h6><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(load)}>{r?'Refresh cutoff close':'Open cutoff close'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<><p>{closeStates[r.status]}</p>{r.candidate?<section aria-label="Cutoff close evidence"><CloseFacts key={r.candidate.sha256} {...props} basis={r.candidate}/></section>:<p>{closeIssues[r.state]}</p>}
      {r.latestRestricted&&<p>Additional source access is required to inspect the latest saved close edition.</p>}
      {r.status==='reopened'&&r.frozen&&r.frozen.candidate.sha256===r.candidate?.sha256&&<p>Update the affected source evidence before preparing the corrected cutoff.</p>}
      {r.frozen&&<section aria-label="Frozen cutoff"><p>Frozen edition {r.frozen.revision} · {r.frozen.actor} · {r.frozen.createdAt} · {r.frozen.reason}</p>
        <button className="text-button" type="button" onClick={()=>follow(r.frozen)}>Open frozen cutoff edition {r.frozen.revision}</button></section>}
      {r.pending&&<section aria-label="Pending cutoff decision"><p>{r.pending.actor} · {r.pending.reason}</p><button className="text-button" type="button" onClick={()=>follow(r.pending)}>Open pending cutoff edition {r.pending.revision}</button></section>}
      {r.latest?.priorClose&&<button className="text-button" type="button" onClick={()=>follow(r.latest.priorClose)}>Open original frozen cutoff</button>}
      {(r.canPrepare||r.canRequestReopen||r.canReview)&&<form className="protected-form" onSubmit={save}><label>{r.canReview?(reopening?'Reopening review reason':'Close review reason'):r.canRequestReopen?'Reopening correction reason':'Close preparation reason'}<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        {r.canPrepare&&<button className="button primary" value="prepare_close" disabled={op.busy}>Prepare cutoff close</button>}{r.canRequestReopen&&<button className="button secondary" value="request_reopen" disabled={op.busy}>Request cutoff reopening</button>}
        {r.canReview&&<>{r.canAccept&&<button className="button primary" value={reviewAction+'/accept'} disabled={op.busy}>{reopening?'Approve cutoff reopening':'Freeze cutoff'}</button>}
          <button className="button secondary" value={reviewAction+'/return'} disabled={op.busy}>{reopening?'Return reopening request':'Return cutoff close'}</button></>}</form>}
      {r.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();op.run(s=>history(s,Number(n)));}}><label>Close edition<input type="number" min={1} max={r.revision} required value={n} onChange={e=>setN(e.target.value)}/></label><button className="text-button" disabled={op.locked}>Open historical cutoff close</button></form>}
      {old?.restricted&&<p>Additional access is required to inspect this original frozen evidence.</p>}{old?.event&&<section aria-label="Historical cutoff close"><CutoffCloseEdition key={old.event.sha256} {...props} event={old.event} onOpen={follow}/></section>}</>}</section>;
}
