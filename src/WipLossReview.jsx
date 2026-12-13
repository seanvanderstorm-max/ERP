import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {SignedEvidenceSource,SignatureEvidenceFields} from './AmendmentBase.jsx';
import {lossCommand,lossPath,treatments,verifiedLossEvent,verifiedLossReview} from './lib/wip-loss-review.mjs';
import {authenticBridge} from './lib/wip-price-bridge.mjs';
import {validForecast} from './lib/wip-forecast.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {SavedPriceBridge} from './WipApprovedPriceBridge.jsx';
import {ForecastFacts} from './WipWorkpaperForecast.jsx';

export function LossBasis({api,ctx,job,cutoff,onFailure,point:p,exposure}){
  const path=lossPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[proof,setProof]=useState(null);
  async function open(signal,k){const v=await api.request(p[k].apiPath,{signal}),e=v?.event;
    if(!(k==='price'?await authenticBridge(e,job,cutoff):await validForecast(e,job,cutoff))||!same(eventPin(e),eventPin(p[k]))||(k==='price'?e.data.closingCents:e.totals.forecastCents)!==p[k+'Cents'])throw Error('The retained source for this forecast loss could not be verified.');
    if(!signal.aborted)setProof({k,e});}
  return <><dl><dt>Approved contract price</dt><dd>{signedDollars(p.priceCents)}</dd><dt>Estimated final cost</dt><dd>{signedDollars(p.forecastCents)}</dd>
    <dt>Estimated final margin</dt><dd>{signedDollars(p.marginCents)}</dd><dt>Estimated loss exposure</dt><dd>{signedDollars(exposure)}</dd></dl>
    {Object.values(p.scope).includes('restricted')&&<p>Some underlying sources were restricted in the saved price or forecast basis.</p>}
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'price'))}>Open loss price edition {p.price.revision}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'forecast'))}>Open loss forecast edition {p.forecast.revision}</button>
    {action.error&&<p role="alert">{action.error}</p>}{proof&&(proof.k==='price'?<SavedPriceBridge {...{api,ctx,job,cutoff,onFailure}} event={proof.e}/>:<ForecastFacts {...{api,ctx,job,cutoff,onFailure}} event={proof.e}/>)}</>;
}
function LossForm({api,ctx,job,cutoff,onFailure,report:r,mode,target,reload,close}){
  const path=lossPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[d,setDraft]=useState({owner:'',routedDate:'',dueDate:'',reviewDate:'',treatment:'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v})),route=mode==='route_loss';
  function submit(evt){evt.preventDefault();action.commit(()=>lossCommand(r,mode,target,d,promiseDay()),(v,c)=>{
    const e=v?.event;return validPin(e)&&e.action===mode&&e.jobId===job.id&&e.cutoff===cutoff&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.reason===c.reason&&same(e.evidence,c.evidence)&&
      (route?e.position.price.sha256===c.priceSha256&&e.position.forecast.sha256===c.forecastSha256&&e.owner===c.owner&&e.routedDate===c.routedDate&&e.dueDate===c.dueDate:e.target.sha256===c.targetSha256&&e.treatment===c.treatment&&e.reviewDate===c.reviewDate);
  },async(_,s)=>{await reload(s);close();},reload);}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{route?'Route forecast loss':'Controller loss disposition'}</legend>
    {route?<><label>Loss review owner<input required maxLength={160} value={d.owner} onChange={e=>set('owner',e.target.value)}/></label>
      <label>Loss routed date<input type="date" required min={cutoff} max={promiseDay()} value={d.routedDate} onChange={e=>set('routedDate',e.target.value)}/></label>
      <label>Loss review due date<input type="date" min={d.routedDate} value={d.dueDate} onChange={e=>set('dueDate',e.target.value)}/></label></>:
      <><label>Loss disposition<select required aria-label="Loss disposition" value={d.treatment} onChange={e=>set('treatment',e.target.value)}><option value="">Choose treatment</option>{Object.entries(treatments).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>Loss review date<input type="date" required min={target.routedDate} max={promiseDay()} value={d.reviewDate} onChange={e=>set('reviewDate',e.target.value)}/></label></>}
    <label>Loss review reason<textarea required maxLength={1000} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Loss review evidence"/></fieldset>{action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact loss review':route?'Save loss routing':'Save loss disposition'}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={close}>Cancel loss entry</button></form>;
}
const missing={missing_basis:'Save a price bridge and a cost forecast for this cutoff to calculate loss exposure.',incompatible_basis:'The current price and forecast cite different assignments. Review their cutoff bases.',restricted:'Access to the saved price and forecast evidence is required to view the current loss exposure.'};
export default function WipLossReview({api,ctx,job,cutoff,onFailure,initial,focusId}){
  const path=lossPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(initial??null),[form,setForm]=useState(null),[opened,setOpened]=useState(null);
  async function load(signal){const v=await api.request(path,{signal});if(!await verifiedLossReview(v,job,cutoff))throw Error('The routed loss and source amounts could not be verified.');
    if(!signal.aborted){setR(v);setForm(null);setOpened(null);}}
  async function history(signal,expected){const v=await api.request(path+'/revisions/'+expected.revision,{signal});if(!await verifiedLossEvent(v?.event,job,cutoff)||!same(v.event,expected))throw Error('The original loss review event could not be verified.');
    if(!signal.aborted)setOpened(v.event);}
  return <section aria-label="Forecast loss review"><h5>Forecast loss review</h5><button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(load)}>{r?'Refresh forecast loss review':'Open forecast loss review'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<>{!focusId&&<section aria-label="Current forecast loss exposure">
      {r.candidate?<LossBasis {...{api,ctx,job,cutoff,onFailure}} point={r.candidate} exposure={r.candidate.exposureCents}/>:<p>{missing[r.candidateState]}</p>}
      {r.canRoute&&!form&&<button className="text-button" type="button" onClick={()=>setForm({mode:'route_loss'})}>Route forecast loss</button>}</section>}
      {r.items.filter(v=>!focusId||v.lossId===focusId).map(item=>{const a=item.routing,b=item.review;return <article aria-label={'Routed forecast loss '+a.revision} key={a.id}><h6>Routed forecast loss {a.revision}</h6>
        <p>{a.owner} · {item.status==='open'?'Awaiting independent review':'Reviewed'} · Exposure {signedDollars(a.exposureCents)} · Routed {a.routedDate}{a.dueDate&&' · Due '+a.dueDate}</p>
        <p>{a.reason}</p>{[a,b].filter(Boolean).map(e=><button className="text-button" type="button" key={e.id} disabled={action.locked} onClick={()=>action.run(s=>history(s,e))}>Open loss event {e.revision}</button>)}
        {b&&<p>{treatments[b.treatment]} · Reviewed by {b.actor} on {b.reviewDate} · {b.reason}</p>}
        {!form&&!b&&r.canReview&&ctx.subject!==a.actor&&<button className="text-button" type="button" onClick={()=>setForm({mode:'review_loss',target:a})}>Record loss disposition</button>}</article>;})}
      {form&&<LossForm {...{api,ctx,job,cutoff,onFailure,...form}} report={r} reload={load} close={()=>setForm(null)}/>}
      {opened&&<section aria-label="Retained loss review event"><h6>Loss event {opened.revision}</h6>
        <p>{opened.owner} · {opened.treatment?treatments[opened.treatment]:'Routed for review'} · {opened.reviewDate??opened.routedDate} · {opened.actor}</p><p style={{whiteSpace:'pre-wrap'}}>{opened.reason}</p>
        <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={opened.evidence} downloadLabel="Download loss review evidence"/><LossBasis {...{api,ctx,job,cutoff,onFailure}} point={opened.position} exposure={opened.exposureCents}/>
        <p>Loss event SHA-256 <code>{opened.sha256}</code></p></section>}</>}</section>;
}
