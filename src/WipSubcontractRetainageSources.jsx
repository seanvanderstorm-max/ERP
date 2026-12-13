import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {payableCommand,payableDraft,payableFields,payableLabel,payableSourcesPath,validPayableEvent,validPayableRow} from './lib/wip-subcontract-retainage-comparison.mjs';
import {retainedSourceEdition,reviewedSourcePage} from './lib/wip-reviewed-source-register.mjs';
import {forecastText} from './lib/wip-forecast.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export const readPayableEdition=(api,job,pin,s)=>retainedSourceEdition(api,job,payableSourcesPath(job),validPayableEvent,pin,s);
export function PayableFacts({api,ctx,job,onFailure,event:e}){
  const d=e.data,path=payableSourcesPath(job),op=useAmendmentAction({api,ctx,path,onFailure}),[original,setOriginal]=useState(null);
  return <article aria-label={'Payable evidence edition '+e.revision}><h6>{payableLabel(d)} · {d.vendor}</h6><p>{d.sourceDate} · {d.agreementReference} · {d.sourceSystem} · {d.accountReference}</p>
    <p>{d.kind==='hold'?'Retainage held':'Retainage released'} {signedDollars(d.amountCents)}{d.grossPayableCents!==null&&' · Gross payable line '+signedDollars(d.grossPayableCents)}</p>
    <p>{d.description}</p><p>{e.status} · {e.actor} · {e.createdAt}</p>{e.review&&<p>{e.review.reason}</p>}{d.reason&&<p>{d.reason}</p>}
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={d.evidence} downloadLabel="Download subcontract payable evidence"/>
    {d.original&&<button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(async s=>{const v=await readPayableEdition(api,job,d.original,s);if(v.data.kind!=='hold'||v.status!=='verified')throw Error('The original payable hold could not be verified.');if(!s.aborted)setOriginal(v);})}>Open original subcontract hold</button>}
    {op.error&&<p role="alert">{op.error}</p>}{original&&<PayableFacts {...{api,ctx,job,onFailure}} event={original}/>}<p>Source SHA-256 <code>{e.sha256}</code></p></article>;
}
function HoldPicker({api,ctx,job,onFailure,d,set}){
  const path=payableSourcesPath(job),op=useAmendmentAction({api,ctx,path,onFailure}),[p,setPage]=useState(null),[label,setLabel]=useState('');
  async function load(s,after){const v=await reviewedSourcePage(api,job,path,validPayableEvent,after,s);if(!s.aborted)setPage(prev=>({...v,items:[...(after?prev.items:[]),...v.items]}));}
  async function select(s,id){const {active}=await api.request(path+'/'+id,{signal:s});if(!validPayableRow(active,job,promiseDay())||active.sourceId!==id||active.kind!=='hold')throw Error('Choose an independently verified original hold.');
    if(!s.aborted){set('original',{sourceId:active.sourceId,revision:active.revision,sha256:active.sha256});setLabel(payableLabel(active));setPage(null);}}
  return <section aria-label="Original subcontract hold"><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>load(s,null))}>Select original subcontract hold</button>
    {d.original&&<p>{label} · Original edition {d.original.revision} · <code>{d.original.sha256}</code></p>}
    {p&&<><ul>{p.items.filter(e=>e.data.kind==='hold').map(e=><li key={e.sourceId}>{e.data.vendor} · {e.data.agreementReference} · <button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>select(s,e.sourceId))}>Use subcontract hold {payableLabel(e.data)}</button></li>)}</ul>
      {p.nextAfterId&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>load(s,p.nextAfterId))}>Load more original subcontract holds</button>}</>}{op.error&&<p role="alert">{op.error}</p>}</section>;
}
function SourceEntry({api,ctx,job,onFailure,prior,reload,close}){
  const path=payableSourcesPath(job)+(prior?'/'+prior.sourceId:''),op=useAmendmentAction({api,ctx,path,onFailure}),[d,setDraft]=useState(()=>payableDraft(prior));
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  function save(evt){evt.preventDefault();op.commit(()=>payableCommand(prior,d,promiseDay()),(v,c)=>{const e=v.event;return validPin(e)&&e.jobId===job.id&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.status==='pending'&&
    Object.keys(c).filter(k=>!['action','expectedRevision','expectedSha256'].includes(k)).every(k=>same(e.data[k],c[k]));},async(v,s)=>{await reload(s,v.event.sourceId);close();},s=>reload(s,prior?.sourceId));}
  return <form className="protected-form" onSubmit={save}><fieldset disabled={op.locked}><legend>Subcontract payable source</legend>
    <label>Subcontract source type<select aria-label="Subcontract source type" value={d.kind} onChange={e=>set('kind',e.target.value)}><option value="hold">Hold on payable</option><option value="release">Release against hold</option></select></label>
    {payableFields.map(([k,l,n])=><label key={k}>{l}<input required maxLength={n} value={d[k]} onChange={e=>set(k,e.target.value)}/></label>)}
    <label>Payable source date<input type="date" required max={promiseDay()} value={d.sourceDate} onChange={e=>set('sourceDate',e.target.value)}/></label>
    {d.kind==='hold'?<label>Gross payable amount<input inputMode="decimal" required value={d.gross} onChange={e=>set('gross',e.target.value)}/></label>:<HoldPicker {...{api,ctx,job,onFailure,d,set}}/>}
    <label>Held or released amount<input inputMode="decimal" required value={d.amount} onChange={e=>set('amount',e.target.value)}/></label><label>Payable source description<textarea required maxLength={1000} value={d.description} onChange={e=>set('description',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Subcontract payable evidence"/>
    {prior&&<label>Subcontract source correction reason<input required maxLength={500} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>}</fieldset>
    {op.error&&<p role="alert">{op.error}</p>}<button className="button primary" disabled={op.busy}>Save subcontract retainage source</button>
    <button type="button" className="text-button" disabled={op.locked} onClick={close}>Cancel payable source entry</button></form>;
}
function SourceDetails({api,ctx,job,onFailure,detail,reload}){
  const e=detail.latest,path=payableSourcesPath(job)+'/'+e.sourceId,op=useAmendmentAction({api,ctx,path,onFailure}),[reason,setReason]=useState(''),[edit,setEdit]=useState(false),[rev,setRev]=useState(String(e.revision)),[old,setOld]=useState(null);
  function review(evt){evt.preventDefault();const decision=evt.nativeEvent.submitter?.value;
    op.commit(()=>({action:'review_subcontract_retainage',expectedRevision:e.revision,expectedSha256:e.sha256,decision,reason:forecastText(reason,1000,'the subcontract source review reason')}),
      (v,c)=>validPin(v.event)&&v.event.jobId===job.id&&v.event.action===c.action&&v.event.sourceId===e.sourceId&&v.event.revision===e.revision+1&&v.event.previousSha256===e.sha256&&same(v.event.data,e.data)&&v.event.review?.decision===decision&&v.event.review.reason===c.reason,
      (_,s)=>reload(s,e.sourceId),s=>reload(s,e.sourceId));}
  return <section aria-label={'Opened subcontract source '+payableLabel(e.data)}><PayableFacts {...{api,ctx,job,onFailure}} event={e}/>
    {detail.active&&detail.active.sha256!==e.sha256&&<p>Current verified edition {detail.active.revision} · {signedDollars(detail.active.amountCents)}</p>}
    {detail.canReview&&<form className="protected-form" onSubmit={review}><label>Subcontract source review reason<textarea required maxLength={1000} value={reason} onChange={v=>setReason(v.target.value)}/></label>
      <button className="button primary" value="verify" disabled={op.busy}>Verify subcontract source</button><button className="button secondary" value="return" disabled={op.busy}>Return subcontract source</button></form>}
    {detail.canRecord&&!edit&&<button type="button" className="text-button" onClick={()=>setEdit(true)}>Revise subcontract source</button>}
    {edit&&<SourceEntry {...{api,ctx,job,onFailure,reload}} prior={e} close={()=>setEdit(false)}/>}
    {e.revision>1&&<form className="protected-form" onSubmit={ev=>{ev.preventDefault();op.run(async s=>{const v=await readPayableEdition(api,job,{sourceId:e.sourceId,revision:Number(rev)},s);if(!s.aborted)setOld(v);});}}>
      <label>Subcontract source edition<input type="number" required min={1} max={e.revision} value={rev} onChange={v=>setRev(v.target.value)}/></label><button className="text-button" disabled={op.locked}>Open subcontract source edition</button></form>}
    {op.error&&<p role="alert">{op.error}</p>}{old&&<PayableFacts {...{api,ctx,job,onFailure}} event={old}/>}</section>;
}
export default function WipSubcontractRetainageSources({api,ctx,job,onFailure}){
  const path=payableSourcesPath(job),op=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[detail,setDetail]=useState(null),[editing,setEditing]=useState(false);
  async function pageOf(s,after){const v=await reviewedSourcePage(api,job,path,validPayableEvent,after,s);if(!s.aborted)setPage(prev=>({...v,items:[...(after?prev.items:[]),...v.items]}));}
  async function open(s,id){const v=await api.request(path+'/'+id,{signal:s});if(!await validPayableEvent(v.latest,job)||v.latest.sourceId!==id||v.active&&!validPayableRow(v.active,job,promiseDay())||typeof v.canReview!=='boolean'||typeof v.canRecord!=='boolean')throw Error('The selected subcontract payable source could not be verified.');
    if(!s.aborted){setDetail(v);setEditing(false);}}
  async function reload(s,id){await pageOf(s,null);if(id)await open(s,id);}
  return <section aria-label="Subcontract retainage sources"><h6>Subcontract retainage sources</h6><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>reload(s,detail?.latest.sourceId))}>{page?'Refresh subcontract retainage sources':'Open subcontract retainage sources'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{page&&<>{page.scope==='restricted'&&<p>Additional document access is required to see all payable sources.</p>}
      {page.canRecord&&!editing&&<button className="text-button" type="button" onClick={()=>setEditing(true)}>Record subcontract retainage source</button>}
      {editing&&<SourceEntry {...{api,ctx,job,onFailure,reload}} prior={null} close={()=>setEditing(false)}/>}
      <ul>{page.items.map(e=><li key={e.sourceId}><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,e.sourceId))}>Open subcontract source {payableLabel(e.data)}</button> · {e.data.vendor} · {e.data.sourceSystem} · {e.status}</li>)}</ul>
      {page.nextAfterId&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>pageOf(s,page.nextAfterId))}>Load more subcontract sources</button>}
      {detail&&<SourceDetails key={detail.latest.sha256} {...{api,ctx,job,onFailure,detail,reload}}/>}</>}</section>;
}
