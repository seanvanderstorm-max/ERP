import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {billingDraft,billingFields,billingKinds,billingLabel,billingSourceCommand,billingSourcesPath,validBillingEvent,validBillingRow} from './lib/wip-billing-reconciliation.mjs';
import {same,validPin} from './lib/collection-applications.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {forecastText} from './lib/wip-forecast.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {retainedSourceEdition,reviewedSourcePage} from './lib/wip-reviewed-source-register.mjs';

async function pageOf(api,job,after,signal){
  return reviewedSourcePage(api,job,billingSourcesPath(job),validBillingEvent,after,signal);
}
async function openBillingEdition(api,job,target,signal){
  return retainedSourceEdition(api,job,billingSourcesPath(job),validBillingEvent,target,signal);
}
export {openBillingEdition};
export function BillingFacts({api,ctx,job,onFailure,event:e}){
  const d=e.data,path=billingSourcesPath(job),op=useAmendmentAction({api,ctx,path,onFailure}),[original,setOriginal]=useState(null);
  return <article aria-label={'Billing evidence edition '+e.revision}><h6>{billingLabel(d)}</h6><p>{billingKinds[d.kind]} · {d.sourceSystem} · {d.accountReference} · {d.billingDate} · {e.status}</p>
    <p>Document key {d.documentKey} · {d.description}</p><p>Gross {signedDollars(d.grossCents)} · Retainage included {signedDollars(d.retainedCents)} · Tax {signedDollars(d.taxCents)}</p>
    {d.reason&&<p>{d.reason}</p>}{e.review&&<p>{e.review.decision==='verify'?'Verified':'Returned'} by {e.actor} · {e.review.reason}</p>}
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={d.evidence} downloadLabel="Download billing source evidence"/>
    {d.reverses&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(async s=>{const v=await openBillingEdition(api,job,d.reverses,s);if(!s.aborted)setOriginal(v);})}>Open original reversed billing source</button>}
    {op.error&&<p role="alert">{op.error}</p>}{original&&<BillingFacts {...{api,ctx,job,onFailure}} event={original}/>}<p>Billing edition {e.revision} · <code>{e.sha256}</code></p></article>;
}
function OriginalPicker({api,ctx,job,onFailure,value,choose}){
  const path=billingSourcesPath(job),op=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null);
  async function load(s,after){const v=await pageOf(api,job,after,s);if(!s.aborted)setPage(prev=>({...v,items:[...(after?prev.items:[]),...v.items]}));}
  async function select(s,id){const d=await api.request(path+'/'+id,{signal:s}),a=d.active;
    if(!validBillingRow(a,job,promiseDay())||a.sourceId!==id||a.kind==='reversal')throw Error('Select a verified invoice or credit line.');if(!s.aborted){choose({sourceId:a.sourceId,revision:a.revision,sha256:a.sha256},billingLabel(a));setPage(null);}}
  return <section aria-label="Original billing source"><button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>load(s,null))}>Select original billing source</button>
    {value&&<p>Original edition {value.revision} · <code>{value.sha256}</code></p>}{op.error&&<p role="alert">{op.error}</p>}
    {page&&<><ul>{page.items.filter(e=>e.data.kind!=='reversal').map(e=><li key={e.sourceId}>{e.data.sourceSystem} · {e.data.billingDate} · <button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>select(s,e.sourceId))}>Use original billing source {billingLabel(e.data)}</button></li>)}</ul>
      {page.nextAfterId&&<button className="text-button" type="button" onClick={()=>op.run(s=>load(s,page.nextAfterId))}>Load more original billing sources</button>}</>}</section>;
}
function Entry({api,ctx,job,onFailure,prior,reload,close}){
  const path=billingSourcesPath(job)+(prior?'/'+prior.sourceId:''),op=useAmendmentAction({api,ctx,path,onFailure}),[d,setDraft]=useState(()=>billingDraft(prior)),[chosen,setChosen]=useState('');
  const change=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  function submit(evt){evt.preventDefault();op.commit(()=>billingSourceCommand(prior,d,promiseDay()),(v,c)=>{const e=v.event;
    return validPin(e)&&e.jobId===job.id&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.status==='pending'&&Object.keys(c).filter(k=>!['action','expectedRevision','expectedSha256'].includes(k)).every(k=>same(e.data[k],c[k]));},
    async(v,s)=>{await reload(s,v.event.sourceId);close();},s=>reload(s,prior?.sourceId));}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={op.locked}><legend>{prior?'Revise':'Record'} billing line</legend>
    {billingFields.map(([k,label,n])=><label key={k}>{label}<input required maxLength={n} value={d[k]} onChange={e=>change(k,e.target.value)}/></label>)}
    <label>Billing line type<select aria-label="Billing line type" value={d.kind} onChange={e=>change('kind',e.target.value)}>{Object.entries(billingKinds).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
    {d.kind==='reversal'&&<><OriginalPicker {...{api,ctx,job,onFailure}} value={d.reverses} choose={(v,l)=>{change('reverses',v);setChosen(l);}}/>{chosen&&<p>{chosen}</p>}</>}
    <label>Billing date<input type="date" required max={promiseDay()} value={d.billingDate} onChange={e=>change('billingDate',e.target.value)}/></label>
    {[['gross','Gross billed amount'],['retained','Retainage included'],['tax','Billing tax']].map(([k,label])=><label key={k}>{label}<input required inputMode="decimal" value={d[k]} onChange={e=>change(k,e.target.value)}/></label>)}
    <label>Billing description<textarea required maxLength={1000} value={d.description} onChange={e=>change('description',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Billing line evidence"/>{prior&&<label>Billing correction reason<input required maxLength={500} value={d.reason} onChange={e=>change('reason',e.target.value)}/></label>}</fieldset>
    {op.error&&<p role="alert">{op.error}</p>}<button className="button primary" disabled={op.busy}>{op.uncertain?'Retry exact billing line':'Save billing line'}</button>
    <button className="text-button" type="button" disabled={op.locked} onClick={close}>Cancel billing entry</button></form>;
}
function Detail({api,ctx,job,onFailure,d,reload}){
  const e=d.latest,path=billingSourcesPath(job)+'/'+e.sourceId,op=useAmendmentAction({api,ctx,path,onFailure}),[reason,setReason]=useState(''),[edit,setEdit]=useState(false),[n,setN]=useState(String(e.revision)),[old,setOld]=useState(null);
  function review(evt){evt.preventDefault();const decision=evt.nativeEvent.submitter.value;
    op.commit(()=>({action:'review_billing_line',expectedRevision:e.revision,expectedSha256:e.sha256,decision,reason:forecastText(reason,1000,'the independent billing review reason')}),
      (v,c)=>validPin(v.event)&&v.event.action===c.action&&v.event.sourceId===e.sourceId&&v.event.revision===e.revision+1&&v.event.previousSha256===e.sha256&&same(v.event.data,e.data)&&v.event.review?.decision===decision&&v.event.review?.reason===c.reason,
      (_,s)=>reload(s,e.sourceId),s=>reload(s,e.sourceId));}
  return <section aria-label={'Opened billing source '+billingLabel(e.data)}><BillingFacts {...{api,ctx,job,onFailure}} event={e}/>
    {d.active&&d.active.sha256!==e.sha256&&<p>Current verified source · Edition {d.active.revision} · {signedDollars(d.active.grossCents)}</p>}
    {d.canReview&&<form className="protected-form" onSubmit={review}><label>Billing review reason<textarea required maxLength={1000} value={reason} onChange={ev=>setReason(ev.target.value)}/></label>
      <button className="button primary" value="verify" disabled={op.busy}>Verify billing line</button><button className="button secondary" value="return" disabled={op.busy}>Return billing line</button></form>}
    {d.canRecord&&!edit&&<button type="button" className="text-button" onClick={()=>setEdit(true)}>Revise billing line</button>}
    {edit&&<Entry {...{api,ctx,job,onFailure,reload}} prior={e} close={()=>setEdit(false)}/>}
    {e.revision>1&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();op.run(async s=>{const v=await openBillingEdition(api,job,{sourceId:e.sourceId,revision:Number(n)},s);if(!s.aborted)setOld(v);});}}>
      <label>Billing source edition<input type="number" min={1} max={e.revision} required value={n} onChange={ev=>setN(ev.target.value)}/></label><button className="text-button" disabled={op.locked}>Open billing source edition</button></form>}
    {op.error&&<p role="alert">{op.error}</p>}{old&&<BillingFacts {...{api,ctx,job,onFailure}} event={old}/>}</section>;
}
export default function WipBillingSources({api,ctx,job,onFailure}){
  const path=billingSourcesPath(job),op=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[d,setD]=useState(null),[edit,setEdit]=useState(false);
  async function list(s,after=null){const v=await pageOf(api,job,after,s);if(!s.aborted)setPage(prev=>({...v,items:[...(after?prev.items:[]),...v.items]}));}
  async function open(s,id){const v=await api.request(path+'/'+id,{signal:s});if(!await validBillingEvent(v.latest,job)||v.latest.sourceId!==id||v.active&&!validBillingRow(v.active,job,promiseDay())||typeof v.canReview!=='boolean'||typeof v.canRecord!=='boolean')throw Error('The selected billing source could not be verified.');
    if(!s.aborted){setD(v);setEdit(false);}}
  async function reload(signal,id){await list(signal);if(id)await open(signal,id);}
  return <section aria-label="Billing source register"><h6>Billing source register</h6><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>reload(s,d?.latest.sourceId))}>{page?'Refresh billing source register':'Open billing source register'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{page&&<>{page.scope==='restricted'&&<p>Additional document access is required to see all billing evidence.</p>}
      {page.canRecord&&!edit&&<button className="text-button" type="button" onClick={()=>setEdit(true)}>Record billing line</button>}{edit&&<Entry {...{api,ctx,job,onFailure,reload}} prior={null} close={()=>setEdit(false)}/>}
      <ul>{page.items.map(e=><li key={e.sourceId}><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,e.sourceId))}>Open billing source {billingLabel(e.data)}</button> · {e.data.sourceSystem} · {e.status}</li>)}</ul>
      {page.nextAfterId&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>list(s,page.nextAfterId))}>Load more billing sources</button>}
      {d&&<Detail key={d.latest.sha256} {...{api,ctx,job,onFailure,d,reload}}/>}</>}</section>;
}
