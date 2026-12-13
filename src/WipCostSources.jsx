import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {actualCost,costCategories,costCommand,costDraft,costKinds,costLabel,costSourcePath,costTextFields,reviewCost} from './lib/wip-cost-inventory.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {same,validPin} from './lib/collection-applications.mjs';

export function CostSourceFacts({api,ctx,job,event:e}){
  const d=e.data;
  return <section aria-label={'Recorded cost source edition '+e.revision}><h6>{d.vendorName} · {costLabel(d)}</h6>
    <p>{d.sourceSystem} · {d.accountReference} · {costKinds[d.evidenceKind]} · {costCategories[d.category]} · {signedDollars(d.amountCents)}</p>
    <p>Accounting date {d.accountingDate} · Service date {d.serviceDate??'not stated'} · {e.status}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{d.description}</p>{d.reason&&<p>Revision reason · {d.reason}</p>}
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={d.evidence} downloadLabel="Download cost source evidence"/>
    {e.review&&<p style={{whiteSpace:'pre-wrap'}}>Reviewed by {e.actor} · {e.review.reason}</p>}<p>Edition {e.revision} · <code>{e.sha256}</code></p></section>;
}
function CostEditor({api,ctx,job,prior,reload,close,onFailure}){
  const path=costSourcePath(job)+(prior?'/'+prior.sourceId:''),action=useAmendmentAction({api,ctx,path,onFailure}),[d,setDraft]=useState(()=>costDraft(prior));
  const set=(k,v)=>setDraft(s=>({...s,[k]:v}));
  function submit(e){e.preventDefault();action.commit(()=>costCommand(prior,d,promiseDay()),(r,c)=>{
    const v=r?.event;return validPin(v)&&v.jobId===job.id&&v.customerId===job.customerId&&v.action===c.action&&v.revision===c.expectedRevision+1&&v.previousSha256===c.expectedSha256&&
      v.status==='pending'&&(!prior||v.sourceId===prior.sourceId)&&[...costTextFields.map(([k])=>k),'serviceDate','accountingDate','category','evidenceKind','amountCents','description','reason'].every(k=>v.data?.[k]===c[k])&&same(v.data.evidence,c.evidence);
  },async(r,s)=>{await reload(s,r.event.sourceId);close();},s=>reload(s,prior?.sourceId));}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{prior?'Revise':'Record'} a cost source line</legend>
    {costTextFields.map(([k,l,n])=><label key={k}>{l}<input required maxLength={n} value={d[k]} onChange={e=>set(k,e.target.value)}/></label>)}
    <label>Cost evidence type<select aria-label="Cost evidence type" value={d.evidenceKind} onChange={e=>set('evidenceKind',e.target.value)}>{Object.entries(costKinds).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
    <label>Source cost category<select aria-label="Source cost category" required value={d.category} onChange={e=>set('category',e.target.value)}><option value="">Choose a cost category</option>{Object.entries(costCategories).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
    <label>Service date<input type="date" max={promiseDay()} value={d.serviceDate} onChange={e=>set('serviceDate',e.target.value)}/></label>
    <label>Accounting date<input type="date" max={promiseDay()} required value={d.accountingDate} onChange={e=>set('accountingDate',e.target.value)}/></label>
    <label>Source cost amount<input required inputMode="text" placeholder="Enter credits as negative amounts" value={d.amount} onChange={e=>set('amount',e.target.value)}/></label>
    <label>Cost source description<textarea rows={3} required maxLength={1000} value={d.description} onChange={e=>set('description',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Cost evidence source"/>
    {prior&&<label>Cost source revision reason<input required maxLength={500} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>}
    </fieldset>{action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact cost observation':'Save job cost source'}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={close}>Cancel cost source entry</button></form>;
}
function CostDetail({api,ctx,job,detail,reload,onFailure}){
  const e=detail.latest,path=costSourcePath(job)+'/'+e.sourceId,action=useAmendmentAction({api,ctx,path,onFailure}),[reason,setReason]=useState(''),[draft,setDraft]=useState(false);
  const [n,setN]=useState(String(e.revision)),[older,setOlder]=useState(null);
  function review(evt){evt.preventDefault();action.commit(()=>reviewCost(e,evt.nativeEvent.submitter?.value,reason),(r,c)=>{
    const v=r?.event;return validPin(v)&&v.jobId===job.id&&v.sourceId===e.sourceId&&v.action===c.action&&v.revision===c.expectedRevision+1&&v.previousSha256===c.expectedSha256&&
      v.review?.decision===c.decision&&v.review.reason===c.reason&&v.review.proposed.sha256===e.sha256&&same(v.data,e.data);
  },(_,s)=>reload(s,e.sourceId),s=>reload(s,e.sourceId));}
  async function historical(signal){
    const revision=Number(n);if(!Number.isSafeInteger(revision)||revision<1||revision>e.revision)throw Error('Choose a saved cost source edition.');
    const r=await api.request(path+'/revisions/'+revision,{signal});if(!await actualCost(r?.event,job)||r.event.sourceId!==e.sourceId||r.event.revision!==revision)throw Error('The historical cost source could not be verified.');
    if(!signal.aborted)setOlder(r.event);
  }
  return <section aria-label={'Opened cost source '+costLabel(e.data)}><CostSourceFacts {...{api,ctx,job}} event={e}/>
    {detail.active&&detail.active.sha256!==e.sha256&&<p>Previous verified cost · {signedDollars(detail.active.amountCents)} · Edition {detail.active.revision}</p>}
    {action.error&&<p role="alert">{action.error}</p>}{detail.canReview&&e.status==='pending'&&e.actor!==ctx.subject&&<form className="protected-form" onSubmit={review}>
      <label>Cost source review reason<textarea required maxLength={1000} disabled={action.locked} value={reason} onChange={evt=>setReason(evt.target.value)}/></label>
      <button className="button primary" value="verify" disabled={action.busy}>Verify job cost source</button><button className="button secondary" value="return" disabled={action.busy}>Return job cost source</button></form>}
    {detail.canRecord&&!draft&&<button type="button" className="text-button" onClick={()=>setDraft(true)}>Revise job cost source</button>}
    {draft&&<CostEditor {...{api,ctx,job,reload,onFailure}} prior={e} close={()=>setDraft(false)}/>}
    {e.revision>1&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();action.run(historical);}}><label>Cost source edition to open<input type="number" required min={1} max={e.revision}
      value={n} onChange={evt=>{setN(evt.target.value);setOlder(null);}}/></label><button className="text-button" disabled={action.locked}>Open cost source edition</button></form>}
    {older&&<section aria-label="Historical job cost source"><CostSourceFacts {...{api,ctx,job}} event={older}/></section>}</section>;
}
export default function WipCostSources({api,ctx,job,onFailure}){
  const path=costSourcePath(job),action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[detail,setDetail]=useState(null),[editor,setEditor]=useState(false);
  async function list(signal,more=false){
    const after=more?page.nextAfterId:null,q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
    const r=await api.request(path+'?'+q,{signal});if(!r||!Array.isArray(r.items)||r.items.length>25||typeof r.canRecord!=='boolean')throw Error('Refresh the job cost source register.');
    let last=after;for(const e of r.items){if(!await actualCost(e,job)||last&&e.sourceId<=last)throw Error('The cost source list could not be verified.');last=e.sourceId;}
    if(r.nextAfterId!==null&&(!r.items.length||last!==r.nextAfterId))throw Error('The cost source page has changed. Refresh the register.');
    if(!signal.aborted)setPage(prev=>({...r,items:[...(more?prev.items:[]),...r.items]}));
  }
  async function open(signal,id){
    const r=await api.request(path+'/'+id,{signal});if(!await actualCost(r?.latest,job)||r.latest.sourceId!==id||typeof r.canRecord!=='boolean'||typeof r.canReview!=='boolean')throw Error('The cost source could not be verified.');
    if(!signal.aborted){setDetail(r);setEditor(false);}
  }
  async function reload(signal,id){await list(signal);if(id)await open(signal,id);}
  return <section aria-label="Job cost sources"><h4>Job cost sources</h4>
    <button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(s=>reload(s,detail?.latest.sourceId))}>{page?'Refresh job cost sources':'Open job cost sources'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<>{page.scope==='restricted'&&<p>Additional document access is required to inspect all source reports.</p>}
      {page.canRecord&&!editor&&<button className="text-button" type="button" onClick={()=>setEditor(true)}>Record job cost source</button>}
      {editor&&<CostEditor {...{api,ctx,job,onFailure,reload}} prior={null} close={()=>setEditor(false)}/>}
      {page.items.length?<ul>{page.items.map(v=><li key={v.sourceId}><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,v.sourceId))}>
        Open cost source {costLabel(v.data)}</button> · {v.data.sourceSystem} · {v.data.accountReference} · {v.status} · {signedDollars(v.data.amountCents)}</li>)}</ul>:<p>No cost source observations visible on this page.</p>}
      {page.nextAfterId&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>list(s,true))}>Load more job cost sources</button>}
      {detail&&<CostDetail key={detail.latest.sha256} {...{api,ctx,job,onFailure,detail,reload}}/>}</>}</section>;
}
