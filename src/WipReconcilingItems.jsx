import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {ControlEdition} from './WipExternalControlComparison.jsx';
import {itemCommand,itemDispositions,itemsPath,validItemEvent,validItemPage,validItemSummary} from './lib/wip-reconciling-items.mjs';
import {validControlEvent} from './lib/wip-external-control-comparison.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
const statusName={open:'Open',resolved:'Resolved',all:'All items'};
export function ReconcilingItemEdition({api,ctx,job,onFailure,event:e}){
  const path=itemsPath(job)+'/'+e.itemId,op=useAmendmentAction({api,ctx,path,onFailure}),[control,setControl]=useState(null);
  async function source(s){const v=await api.request(e.control.apiPath,{signal:s});if(!await validControlEvent(v.event,job,e.originCutoff)||v.event.decision!=='accept'||
    !same(eventPin(e.control),eventPin(v.event))||v.event.amounts.differenceCents!==e.differenceCents)throw Error('The original accepted control differs from this item.');if(!s.aborted)setControl(v.event);}
  return <article aria-label={'Reconciling item edition '+e.revision}><h6>Reconciling item edition {e.revision}</h6><p>{statusName[e.status]} · Effective {e.date} · Original cutoff {e.originCutoff}</p>
    <p>{e.owner} · Due {e.dueDate} · Difference {signedDollars(e.differenceCents)}</p><p style={{whiteSpace:'pre-wrap'}}>{e.evidenceRequest}</p>
    {e.disposition&&<><p>{itemDispositions[e.disposition.kind]} · {e.disposition.date} · {e.disposition.reason}</p><SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.disposition.evidence} downloadLabel="Download reconciling item disposition evidence"/></>}
    <p>{e.actor} · {e.createdAt} · {e.reason}</p><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(source)}>Open original control comparison</button>
    {op.error&&<p role="alert">{op.error}</p>}{control&&<ControlEdition {...{api,ctx,job,onFailure}} cutoff={e.originCutoff} event={control}/>}<p>Edition SHA-256 <code>{e.sha256}</code></p></article>;
}
export function ItemForm({api,ctx,job,onFailure,view,mode,reload,close}){
  const opening=mode==='open',resolve=mode==='resolve',i=view.item,path=itemsPath(job)+(opening?'':'/'+i.itemId),op=useAmendmentAction({api,ctx,path,onFailure});
  const [d,setDraft]=useState(()=>({date:opening?view.cutoff:promiseDay(),owner:i?.owner??'',dueDate:i?.dueDate??'',request:i?.evidenceRequest??'',reason:'',kind:'',evidence:{kind:'external_reference',reference:'',sha256:''}}));
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v}));function save(evt){evt.preventDefault();op.commit(()=>itemCommand(mode,view,d,promiseDay()),(v,c)=>{const e=v.event;return validPin(e)&&e.jobId===job.id&&e.action===c.action&&
    e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.date===c.date&&e.reason===c.reason&&(opening?e.control?.sha256===c.controlSha256:e.itemId===i.itemId)&&
    (resolve?e.disposition.kind===c.kind&&same(e.disposition.evidence,c.evidence):e.owner===c.owner&&e.dueDate===c.dueDate&&e.evidenceRequest===c.evidenceRequest);},async(v,s)=>{await reload(s,v.event.itemId);close();},s=>reload(s,i?.itemId));}
  return <form className="protected-form" onSubmit={save}><fieldset disabled={op.locked}><legend>{opening?'Open sourced control difference':resolve?'Record item disposition':'Change item assignment'}</legend>
    <label>{opening?'Item opening date':resolve?'Disposition date':'Reassignment date'}<input required type="date" min={opening?view.cutoff:i.date} max={promiseDay()} value={d.date} onChange={e=>set('date',e.target.value)}/></label>
    {resolve?<><label>Item disposition<select aria-label="Item disposition" required value={d.kind} onChange={e=>set('kind',e.target.value)}><option value="">Choose disposition</option>{Object.entries(itemDispositions).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
      <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Reconciling item disposition evidence"/></>:<>
      <label>{opening?'Item owner':'New item owner'}<input required maxLength={160} value={d.owner} onChange={e=>set('owner',e.target.value)}/></label>
      <label>{opening?'Item due date':'Updated due date'}<input required type="date" value={d.dueDate} onChange={e=>set('dueDate',e.target.value)}/></label>
      <label>{opening?'Requested evidence':'Updated evidence request'}<textarea required maxLength={1000} value={d.request} onChange={e=>set('request',e.target.value)}/></label></>}
    <label>{opening?'Item opening reason':resolve?'Disposition reason':'Reassignment reason'}<textarea required maxLength={1000} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label></fieldset>
    {op.error&&<p role="alert">{op.error}</p>}<button className="button primary" disabled={op.busy}>{opening?'Open item for control difference':resolve?'Save item disposition':'Save item assignment'}</button>
    {!opening&&<button type="button" className="text-button" disabled={op.locked} onClick={close}>Cancel item action</button>}</form>;
}
export default function WipReconcilingItems({api,ctx,job,cutoff,onFailure}){
  const path=itemsPath(job),op=useAmendmentAction({api,ctx,path,onFailure}),[day,setDay]=useState(cutoff),[status,setStatus]=useState('open'),[page,setPage]=useState(null);
  const [detail,setDetail]=useState(null),[asOf,setAsOf]=useState(null),[form,setForm]=useState(''),[rev,setRev]=useState('1'),[old,setOld]=useState(null);
  async function list(s,date,filter,after=null){const q=new URLSearchParams({cutoff:date,status:filter,limit:'25'});if(after)q.set('afterId',after);const v=await api.request(path+'?'+q,{signal:s});
    if(!validItemPage(v,job,date,filter,after))throw Error('The dated differences and retained assignment references could not be verified.');
    if(!s.aborted)setPage(p=>({...v,filter,items:[...(after?p.items:[]),...v.items]}));}
  async function read(s,id,n){const v=await api.request(path+'/'+id+'/revisions/'+n,{signal:s});if(!await validItemEvent(v.event,job)||v.event.revision!==n||v.event.itemId!==id)throw Error('The original reconciling item edition could not be verified.');return v.event;}
  async function open(s,id,pin){const d=await api.request(path+'/'+id,{signal:s});if(!validItemSummary(d.item,job)||d.item.itemId!==id||!await validItemEvent(d.latest,job)||!same(eventPin(d.latest),eventPin(d.item.event))||
    typeof d.canAssign!=='boolean'||typeof d.canResolve!=='boolean')throw Error('The current reconciling item could not be verified.');
    const at=pin&&pin.sha256!==d.latest.sha256?await read(s,id,pin.revision):null;if(at&&!same(eventPin(at),eventPin(pin)))throw Error('The selected dated assignment differs from the recorded edition.');
    if(!s.aborted){setDetail(d);setAsOf(at);setRev(String(d.latest.revision));setOld(null);setForm('');}}
  async function reload(s,id){await list(s,page.cutoff,page.filter);if(id)await open(s,id);}
  async function filter(s){await list(s,day,status);if(!s.aborted){setDetail(null);setAsOf(null);setOld(null);setForm('');}}
  return <section aria-label="Reconciling items"><h6>Reconciling items</h6><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(filter)}>{page?'Refresh reconciling items':'Open reconciling items'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{page&&<><form className="protected-form" onSubmit={e=>{e.preventDefault();op.run(filter);}}><label>Reconciling items cutoff<input required type="date" max={promiseDay()} value={day} onChange={e=>setDay(e.target.value)}/></label>
      <label>Reconciling item status<select aria-label="Reconciling item status" value={status} onChange={e=>setStatus(e.target.value)}>{Object.entries(statusName).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
      <button className="text-button" disabled={op.locked}>Load reconciling items</button></form>
      {page.control&&<p>Control cutoff {page.cutoff} · {signedDollars(page.differenceCents)} · Accepted edition {page.control.revision}</p>}
      {page.canOpen&&<ItemForm key={page.control.sha256} {...{api,ctx,job,onFailure,reload}} view={page} mode="open" close={()=>{}}/>}
      <p>Items as of {page.cutoff}</p>{!page.items.length&&<p>No matching items at this cutoff.</p>}<ul>{page.items.map(i=><li key={i.itemId}><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,i.itemId,i.event))}>Open reconciling item {i.owner}</button> · {statusName[i.status]} · Due {i.dueDate} · {signedDollars(i.differenceCents)} · Original cutoff {i.originCutoff}</li>)}</ul>
      {page.nextAfterId&&<button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>list(s,page.cutoff,page.filter,page.nextAfterId))}>Load more reconciling items</button>}
      {asOf&&<section aria-label="Item at selected cutoff"><ReconcilingItemEdition {...{api,ctx,job,onFailure}} event={asOf}/></section>}
      {detail&&<section aria-label="Current reconciling item"><ReconcilingItemEdition {...{api,ctx,job,onFailure}} event={detail.latest}/>
        {!form&&detail.canAssign&&<button className="text-button" type="button" onClick={()=>setForm('assign')}>Reassign reconciling item</button>}{!form&&detail.canResolve&&<button className="text-button" type="button" onClick={()=>setForm('resolve')}>Resolve reconciling item</button>}
        {form&&<ItemForm key={form+detail.latest.sha256} {...{api,ctx,job,onFailure,reload}} view={detail} mode={form} close={()=>setForm('')}/>}
        <form className="protected-form" onSubmit={evt=>{evt.preventDefault();op.run(async s=>{const e=await read(s,detail.item.itemId,Number(rev));if(!s.aborted)setOld(e);});}}><label>Reconciling item edition<input type="number" min={1} max={detail.latest.revision} required value={rev} onChange={e=>setRev(e.target.value)}/></label><button className="text-button" disabled={op.locked}>Open historical reconciling item</button></form>
        {old&&<section aria-label="Historical reconciling item"><ReconcilingItemEdition {...{api,ctx,job,onFailure}} event={old}/></section>}</section>}</>}</section>;
}
