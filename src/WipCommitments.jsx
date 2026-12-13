import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {SignedEvidenceSource,SignatureEvidenceFields} from './AmendmentBase.jsx';
import {commitmentCommand,commitmentDraft,commitmentFields,commitmentPath,commitmentTypes,forecastText,validCommitment} from './lib/wip-forecast.mjs';
import {costLabel,costCategories} from './lib/wip-cost-inventory.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export function CommitmentFacts({api,ctx,job,event:e}){
  const d=e.data;return <section aria-label={'Commitment evidence edition '+e.revision}><h6>{d.vendorName} · {costLabel(d)}</h6>
    <p>{commitmentTypes[d.kind]} · {d.sourceSystem} · {d.accountReference} · {costCategories[d.category]} · {e.status}</p>
    <dl><dt>Original commitment</dt><dd>{signedDollars(d.committedCents)} · {d.commitmentDate}</dd><dt>Remaining commitment</dt><dd>{signedDollars(d.remainingCents)} · {d.asOfDate}</dd></dl>
    <p style={{whiteSpace:'pre-wrap'}}>{d.description}</p>{d.reason&&<p>{d.reason}</p>}{e.review&&<p>Reviewed by {e.actor} · {e.review.reason}</p>}
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={d.evidence} downloadLabel="Download commitment evidence"/><p>Edition {e.revision} · <code>{e.sha256}</code></p></section>;
}
function Entry({api,ctx,job,onFailure,prior,reload,close}){
  const path=commitmentPath(job)+(prior?'/'+prior.sourceId:''),action=useAmendmentAction({api,ctx,path,onFailure}),[d,setDraft]=useState(()=>commitmentDraft(prior));
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  function submit(e){e.preventDefault();action.commit(()=>commitmentCommand(prior,d,promiseDay()),(r,c)=>{
    const v=r?.event;return validPin(v)&&v.jobId===job.id&&v.action===c.action&&v.revision===c.expectedRevision+1&&v.previousSha256===c.expectedSha256&&v.status==='pending'&&
      (!prior||v.sourceId===prior.sourceId)&&Object.keys(c).filter(k=>!['action','expectedRevision','expectedSha256'].includes(k)).every(k=>same(v.data?.[k],c[k]));
  },async(out,s)=>{await reload(s,out.event.sourceId);close();},s=>reload(s,prior?.sourceId));}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{prior?'Revise':'Record'} commitment line</legend>
    {commitmentFields.map(([k,label,n])=><label key={k}>{label}<input required maxLength={n} value={d[k]} onChange={e=>set(k,e.target.value)}/></label>)}
    <label>Commitment type<select aria-label="Commitment type" value={d.kind} onChange={e=>set('kind',e.target.value)}>{Object.entries(commitmentTypes).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
    <label>Commitment cost category<select aria-label="Commitment cost category" required value={d.category} onChange={e=>set('category',e.target.value)}><option value="">Choose a category</option>{Object.entries(costCategories).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
    <label>Commitment date<input type="date" required max={promiseDay()} value={d.commitmentDate} onChange={e=>set('commitmentDate',e.target.value)}/></label>
    <label>Commitment balance date<input type="date" required min={d.commitmentDate} max={promiseDay()} value={d.asOfDate} onChange={e=>set('asOfDate',e.target.value)}/></label>
    <label>Original commitment amount<input required inputMode="decimal" value={d.committed} onChange={e=>set('committed',e.target.value)}/></label>
    <label>Remaining commitment amount<input required inputMode="decimal" value={d.remaining} onChange={e=>set('remaining',e.target.value)}/></label>
    <label>Commitment description<textarea required maxLength={1000} value={d.description} onChange={e=>set('description',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Commitment evidence"/>{prior&&<label>Commitment revision reason<input required maxLength={500} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>}
    </fieldset>{action.error&&<p role="alert">{action.error}</p>}<button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact commitment':'Save commitment'}</button>
    <button type="button" className="text-button" onClick={close} disabled={action.locked}>Cancel commitment entry</button></form>;
}
function Detail({api,ctx,job,onFailure,d,reload}){
  const e=d.latest,path=commitmentPath(job)+'/'+e.sourceId,action=useAmendmentAction({api,ctx,path,onFailure}),[reason,setReason]=useState(''),[edit,setEdit]=useState(false),[n,setN]=useState(String(e.revision)),[prior,setPrior]=useState(null);
  function review(evt){evt.preventDefault();const decision=evt.nativeEvent.submitter?.value;action.commit(()=>({action:'review_commitment',expectedRevision:e.revision,expectedSha256:e.sha256,decision,reason:forecastText(reason,1000,'the commitment review reason')}),
    (r,c)=>{const v=r?.event;return validPin(v)&&v.jobId===job.id&&v.sourceId===e.sourceId&&v.action===c.action&&v.previousSha256===e.sha256&&v.revision===e.revision+1&&v.review?.decision===decision&&v.review.reason===c.reason&&same(v.data,e.data);},
    (_,s)=>reload(s,e.sourceId),s=>reload(s,e.sourceId));}
  async function history(signal){const rev=Number(n),v=await api.request(path+'/revisions/'+rev,{signal});if(!await validCommitment(v?.event,job)||v.event.sourceId!==e.sourceId||v.event.revision!==rev)throw Error('The commitment edition could not be verified.');
    if(!signal.aborted)setPrior(v.event);}
  return <section aria-label={'Opened commitment '+costLabel(e.data)}><CommitmentFacts {...{api,ctx,job}} event={e}/>
    {d.active&&d.active.sha256!==e.sha256&&<p>Last verified remaining commitment · {signedDollars(d.active.remainingCents)} · Edition {d.active.revision}</p>}
    {action.error&&<p role="alert">{action.error}</p>}{d.canReview&&e.status==='pending'&&e.actor!==ctx.subject&&<form className="protected-form" onSubmit={review}>
      <label>Commitment review reason<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="button primary" disabled={action.busy} value="verify">Verify commitment</button>
      <button className="button secondary" disabled={action.busy} value="return">Return commitment</button></form>}
    {d.canRecord&&!edit&&<button className="text-button" type="button" onClick={()=>setEdit(true)}>Revise commitment</button>}{edit&&<Entry {...{api,ctx,job,onFailure,reload}} prior={e} close={()=>setEdit(false)}/>}
    {e.revision>1&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();action.run(history);}}><label>Commitment edition to open<input type="number" required min={1} max={e.revision} value={n}
      onChange={evt=>{setN(evt.target.value);setPrior(null);}}/></label><button className="text-button" disabled={action.locked}>Open commitment edition</button></form>}
    {prior&&<CommitmentFacts {...{api,ctx,job}} event={prior}/>}</section>;
}
export default function WipCommitments({api,ctx,job,onFailure}){
  const path=commitmentPath(job),action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[d,setD]=useState(null),[edit,setEdit]=useState(false);
  async function list(signal,more=false){const after=more?page.nextAfterId:null,q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
    const r=await api.request(path+'?'+q,{signal});if(!Array.isArray(r?.items)||typeof r.canRecord!=='boolean')throw Error('Refresh the commitment register.');
    let last=after;for(const e of r.items){if(!await validCommitment(e,job)||last&&e.sourceId<=last)throw Error('The commitment register could not be verified.');last=e.sourceId;}
    if(r.nextAfterId!==null&&(!r.items.length||r.nextAfterId!==last))throw Error('The commitment page has changed. Refresh the register.');
    if(!signal.aborted)setPage(prev=>({...r,items:[...(more?prev.items:[]),...r.items]}));}
  async function open(signal,id){const r=await api.request(path+'/'+id,{signal});if(!await validCommitment(r?.latest,job)||r.latest.sourceId!==id||typeof r.canReview!=='boolean'||typeof r.canRecord!=='boolean')throw Error('The selected commitment could not be verified.');if(!signal.aborted){setD(r);setEdit(false);}}
  async function reload(signal,id){await list(signal);if(id)await open(signal,id);}
  return <section aria-label="Commitment register"><h6>Commitment register</h6><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>reload(s,d?.latest.sourceId))}>{page?'Refresh commitment register':'Open commitment register'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<>{page.scope==='restricted'&&<p>Additional document access is required to see all commitments.</p>}
      {page.canRecord&&!edit&&<button type="button" className="text-button" onClick={()=>setEdit(true)}>Record commitment</button>}{edit&&<Entry {...{api,ctx,job,onFailure,reload}} prior={null} close={()=>setEdit(false)}/>}
      {page.items.length?<ul>{page.items.map(e=><li key={e.sourceId}><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,e.sourceId))}>Open commitment {costLabel(e.data)}</button> · {e.data.vendorName} · {e.data.sourceSystem} · {e.status}</li>)}</ul>:<p>No visible commitments in the register.</p>}
      {page.nextAfterId&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>list(s,true))}>Load more commitments</button>}{d&&<Detail key={d.latest.sha256} {...{api,ctx,job,onFailure,d,reload}}/>}</>}</section>;
}
