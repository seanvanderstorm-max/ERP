import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {authenticSignedChange,changeDraft,changeRegister,recordChange,reviewChange,validBridgeSource,validChangePage} from './lib/wip-price-bridge.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {same,validPin} from './lib/collection-applications.mjs';

export function SignedChangeFacts({api,ctx,job,event:e}){
  const d=e.data;
  return <section aria-label={'Signed change edition '+e.revision}><h6>{d.reference} · {signedDollars(d.amountCents)}</h6>
    <p>{e.status} · Edition {e.revision} · {d.signer} · Signed {d.signedDate} · Effective {d.effectiveDate}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{d.description}</p>
    {d.reason&&<p>Revision reason · {d.reason}</p>}{e.review&&<p style={{whiteSpace:'pre-wrap'}}>Reviewed by {e.actor} · {e.review.reason}</p>}
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={d.evidence} downloadLabel="Download signed change evidence"/>
    <p>Source edition SHA-256 <code>{e.sha256}</code></p></section>;
}
function ChangeEditor({api,ctx,job,base,prior,refresh,onClose,onFailure}){
  const path=changeRegister(job)+(prior?'/'+prior.changeId:''),action=useAmendmentAction({api,ctx,path,onFailure}),[draft,setDraft]=useState(()=>changeDraft(prior));
  const update=(k,v)=>setDraft(d=>({...d,[k]:v}));
  function submit(e){e.preventDefault();action.commit(()=>recordChange(base,prior,draft,promiseDay()),(r,c)=>{
    const v=r?.event;return validPin(v)&&v.jobId===job.id&&v.customerId===job.customerId&&v.action===c.action&&v.previousSha256===c.expectedSha256&&v.revision===c.expectedRevision+1&&
      v.status==='pending'&&v.base?.sha256===c.baseSha256&&(!prior||v.changeId===prior.changeId)&&['reference','signer','signedDate','effectiveDate','description','amountCents','reason'].every(k=>v.data?.[k]===c[k])&&same(v.data.evidence,c.evidence);
  },async(r,signal)=>{await refresh(signal,r.event.changeId);onClose();},s=>refresh(s,prior?.changeId));}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{prior?'Revise':'Record'} signed job change</legend>
    <label>Change reference<input required maxLength={160} value={draft.reference} onChange={e=>update('reference',e.target.value)}/></label>
    <label>Customer signer<input required maxLength={160} value={draft.signer} onChange={e=>update('signer',e.target.value)}/></label>
    <label>Signed change date<input type="date" required max={promiseDay()} value={draft.signedDate} onChange={e=>update('signedDate',e.target.value)}/></label>
    <label>Change effective date<input type="date" required value={draft.effectiveDate} onChange={e=>update('effectiveDate',e.target.value)}/></label>
    <label>Authorized change amount<input required inputMode="text" placeholder="Use a minus sign for a deduction" value={draft.amount} onChange={e=>update('amount',e.target.value)}/></label>
    <label>Signed change description<textarea required rows={3} maxLength={1000} value={draft.description} onChange={e=>update('description',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Signed change evidence source"/>
    {prior&&<label>Change revision reason<input required maxLength={500} value={draft.reason} onChange={e=>update('reason',e.target.value)}/></label>}
    </fieldset>{action.error&&<p role="alert">{action.error}</p>}<button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact signed change':'Save signed job change'}</button>
    <button type="button" className="text-button" disabled={action.locked} onClick={onClose}>Cancel signed change</button></form>;
}
function ChangeDetail({api,ctx,job,detail,refresh,base,onFailure}){
  const current=detail.latest,path=changeRegister(job)+'/'+current.changeId,action=useAmendmentAction({api,ctx,path,onFailure});
  const [note,setNote]=useState(''),[editing,setEditing]=useState(false),[revision,setRevision]=useState(String(current.revision)),[retained,setRetained]=useState(null);
  function review(e){
    e.preventDefault();const decision=e.nativeEvent.submitter?.value;action.commit(()=>reviewChange(current,decision,note),(r,c)=>{
      const v=r?.event;return validPin(v)&&v.changeId===current.changeId&&v.jobId===job.id&&v.action===c.action&&v.revision===c.expectedRevision+1&&
        v.previousSha256===current.sha256&&v.review?.decision===c.decision&&v.review.reason===c.reason&&v.review.proposed?.sha256===current.sha256&&same(v.data,current.data);
    },(_,s)=>refresh(s,current.changeId),s=>refresh(s,current.changeId));
  }
  async function older(signal){
    const n=Number(revision);if(!Number.isSafeInteger(n)||n<1||n>current.revision)throw Error('Choose a saved source edition.');
    const r=await api.request(path+'/revisions/'+n,{signal});if(!await authenticSignedChange(r?.event,job)||r.event.changeId!==current.changeId||r.event.revision!==n)throw Error('The signed source edition could not be verified.');
    if(!signal.aborted)setRetained(r.event);
  }
  return <section aria-label={'Opened signed change '+current.data.reference}><SignedChangeFacts {...{api,ctx,job}} event={current}/>
    {detail.active&&detail.active.sha256!==current.sha256&&<section aria-label="Prior verified signed change"><h6>Prior verified signed change</h6><SignedChangeFacts {...{api,ctx,job}} event={detail.active}/></section>}
    {detail.canReview&&current.status==='pending'&&ctx.subject!==current.actor&&<form className="protected-form" onSubmit={review}><fieldset disabled={action.locked}>
      <legend>Independent change review</legend><label>Change review reason<textarea required maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label></fieldset>
      <button value="verify" className="button primary" disabled={action.busy}>Verify signed job change</button><button value="return" className="button secondary" disabled={action.busy}>Return signed job change</button></form>}
    {action.error&&<p role="alert">{action.error}</p>}
    {detail.canRecord&&base&&!editing&&<button type="button" className="text-button" onClick={()=>setEditing(true)}>Revise signed job change</button>}
    {editing&&<ChangeEditor {...{api,ctx,job,base,onFailure,refresh}} prior={current} onClose={()=>setEditing(false)}/>}
    {current.revision>1&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(older);}}>
      <label>Signed change edition to open<input type="number" required min={1} max={current.revision} value={revision} onChange={e=>{setRevision(e.target.value);setRetained(null);}}/></label>
      <button className="text-button" disabled={action.locked}>Open signed change edition</button></form>}
    {retained&&<section aria-label="Historical signed job change"><SignedChangeFacts {...{api,ctx,job}} event={retained}/></section>}</section>;
}
export default function WipSignedChanges({api,ctx,job,onFailure}){
  const path=changeRegister(job),action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[detail,setDetail]=useState(null),[editing,setEditing]=useState(false);
  async function list(signal,after=null){
    const q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
    const r=await api.request(path+'?'+q,{signal});if(!await validChangePage(r,job,after))throw Error('The signed job change register could not be verified.');
    if(!signal.aborted)setPage(v=>({...r,items:[...(after?v.items:[]),...r.items]}));
  }
  async function open(signal,id){
    const d=await api.request(path+'/'+id,{signal});
    if(!await authenticSignedChange(d?.latest,job)||d.latest.changeId!==id||typeof d.canRecord!=='boolean'||typeof d.canReview!=='boolean'||
      d.active!==null&&(!validBridgeSource(d.active,job)||d.active.changeId!==id||d.active.sourceKind!=='job_signed_change'))throw Error('The selected change could not be verified.');
    let active=null;
    if(d.active){
      active=d.active.sha256===d.latest.sha256?d.latest:(await api.request(d.active.apiPath,{signal})).event;
      if(!await authenticSignedChange(active,job)||active.status!=='verified'||active.sha256!==d.active.sha256||active.changeId!==id||active.data.amountCents!==d.active.amountCents||
        active.data.evidence.sha256!==d.active.instrumentSha256)throw Error('The operative signed change differs from its original source.');
    }
    if(!signal.aborted)setDetail({...d,active});
  }
  async function refresh(signal,id){await list(signal);if(id)await open(signal,id);else if(!signal.aborted)setDetail(null);}
  return <section aria-label="Signed job changes"><h4>Signed job changes</h4>
    <button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(s=>refresh(s,detail?.latest.changeId))}>{page?'Refresh signed job changes':'Open signed job changes'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<>
      {page.scope==='restricted'&&<p>Only changes supported by evidence you can access are visible.</p>}
      {page.canRecord&&!editing&&<button className="text-button" type="button" onClick={()=>setEditing(true)}>Record signed job change</button>}
      {editing&&<ChangeEditor {...{api,ctx,job,onFailure,refresh}} base={page.base} prior={null} onClose={()=>setEditing(false)}/>}
      {!page.base&&<p>A verified signed contract is required to record a customer change.</p>}
      {page.items.length?<ul>{page.items.map(v=><li key={v.changeId}><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,v.changeId))}>
        Open signed change {v.data.reference}</button> · {v.status} · {signedDollars(v.data.amountCents)}</li>)}</ul>:<p>No signed changes visible on this page.</p>}
      {page.nextAfterId&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>list(s,page.nextAfterId))}>Load more signed job changes</button>}
      {detail&&<ChangeDetail key={detail.latest.sha256} {...{api,ctx,job,onFailure,detail,refresh}} base={page.base}/>}</>}</section>;
}
