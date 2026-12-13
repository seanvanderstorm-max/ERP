import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {amendDraftCommand,amendmentStatusNames,amendmentText,recordBaseCommand,validAmendment,validAmendmentBase,validAmendmentEdition} from './lib/customer-amendments.mjs';
import {AmendmentBaseFacts,AmendmentBaseFields,blankAmendmentBase} from './AmendmentBase.jsx';
import AmendmentPricing,{AcceptedCounterFacts,PriceBreakdown} from './AmendmentPricing.jsx';
import AmendmentPresentationReview,{PresentationReviewFacts} from './AmendmentPresentationReview.jsx';
import CustomerAmendmentEditions from './CustomerAmendmentEditions.jsx';
import AmendmentPresentations from './AmendmentPresentations.jsx';
import AmendmentDecisions from './AmendmentDecisions.jsx';
import AmendmentSignedInstruments from './AmendmentSignedInstruments.jsx';
import AmendmentAuthorityReconciliation from './AmendmentAuthorityReconciliation.jsx';

const canRead=ctx=>['claims:read','jobs:read','supplements:read','contracts:read'].every(g=>ctx.grants.includes(g));
const checkedPage=(page,validate,cursor)=>Boolean(page&&Array.isArray(page.items)&&page.items.every(validate)&&
  (page.nextAfterId===null||typeof page.nextAfterId==='string'&&page.nextAfterId!==cursor&&page.items.length));
function AmendmentFacts({event,api,ctx,children}){
  const e=event.supplementEdition;
  return <section id={'customer-amendment-'+event.amendmentId} aria-label="Customer amendment detail"><h5>{event.title}</h5>
    <p>{amendmentStatusNames[event.status]} · revision {event.revision} · {event.description}</p>
    <AmendmentBaseFacts base={event.base} {...{api,ctx}}/>
    <h6>Saved supplement edition</h6><p>{e.title} · Edition {e.revision} · Requested amount {signedDollars(e.requestedCents)}</p>
    <p>Supplement {e.supplementId} · Edition {e.id}</p><p>Edition SHA-256 <code>{e.sha256}</code></p>
    <p>Package source SHA-256 <code>{e.sourceSha256}</code></p>
    {event.acceptedCounter&&<AcceptedCounterFacts counter={event.acceptedCounter}/>}
    {children}
  </section>;
}
export default function CustomerAmendments({api,ctx,claim,job,initialAmendment,openOnMount=false,onSupplement,onFailure}){
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/customer-amendments';
  const [report,setReport]=useState(null),[selected,setSelected]=useState(null),[baseHistory,setBaseHistory]=useState(null);
  const [history,setHistory]=useState(null);
  const [presentationChange,setPresentationChange]=useState(0),[decisionChange,setDecisionChange]=useState(0);
  const [form,setForm]=useState(''),[draft,setDraft]=useState(null),[editions,setEditions]=useState(null),[reviewNote,setReviewNote]=useState('');
  const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState('');
  const active=useRef(null),pending=useRef(null),locked=busy||uncertain;
  useEffect(()=>()=>{active.current?.abort();},[api,path]);
  const write=job.state!=='archived'&&ctx.grants.includes('claims:write'),create=write&&ctx.grants.includes('contracts:create');
  const review=write&&ctx.grants.includes('contracts:accept')&&report?.base?.status==='recorded'&&ctx.subject!==report.base.recordedBy&&
    (report.base.evidence.kind!=='job_document'||ctx.grants.includes('documents:read'));
  const baseValid=e=>validAmendmentBase(e,job.id,job.customerId);
  const amendValid=e=>validAmendment(e,claim,job.customerId);
  function updatedAmendment(event){
    setSelected(event);setHistory(null);setReport(r=>({...r,items:r.items.map(i=>i.amendmentId===event.amendmentId?event:i)}));
  }
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  async function load(signal,more=false){
    const cursor=more?report.nextAfterId:null;
    const data=await api.request(path+(cursor?'?afterId='+encodeURIComponent(cursor):''),{signal});
    if(data?.job?.id!==job.id||data.job.customerId!==job.customerId||!checkedPage(data,amendValid,cursor)||
      data.base!==null&&!baseValid(data.base)||data.nativeConversion!==null&&
      (data.nativeConversion?.provenance!=='synthetic_conversion'||data.nativeConversion.legalAccepted!==false))throw Error('The job and amendment sources could not be verified.');
    if(!signal.aborted)setReport(more?{...data,items:[...report.items,...data.items]}:data);
  }
  async function loadEditions(signal,more=false){
    const cursor=more?editions.nextAfterId:null,result=await api.request(path+'/editions'+(cursor?'?afterId='+encodeURIComponent(cursor):''),{signal});
    if(!checkedPage(result,validAmendmentEdition,cursor))throw Error('The saved supplement editions could not be verified.');
    if(!signal.aborted)setEditions(more?{...result,items:[...editions.items,...result.items]}:result);
  }
  function inspect(event,matchSnapshot=false){
    run(async signal=>{
      if(!report)await load(signal);
      const data=await api.request(path+'/'+encodeURIComponent(event.amendmentId),{signal});
      if(!amendValid(data?.latest)||data.latest.amendmentId!==event.amendmentId)throw Error('The selected customer amendment could not be verified.');
      if(matchSnapshot&&data.latest.sha256!==event.sha256)throw Error('This amendment changed. Refresh the source list and select its current revision.');
      if(!signal.aborted){setSelected(data.latest);setHistory(null);
        if(matchSnapshot)requestAnimationFrame(()=>document.getElementById('customer-amendment-'+event.amendmentId)?.scrollIntoView());}
    });
  }
  useEffect(()=>{
    if(initialAmendment?.claimId===claim.id&&initialAmendment.jobId===job.id&&initialAmendment.branchId===claim.branchId){
      inspect({amendmentId:initialAmendment.amendmentId,sha256:initialAmendment.amendment.sha256},true);
    }else if(openOnMount&&canRead(ctx)){void run(signal=>load(signal));}
  },[initialAmendment,openOnMount,claim.id,job.id,claim.branchId]);
  function historyPage(){
    run(async signal=>{
      const before=history?.nextBeforeRevision,result=await api.request(path+'/'+encodeURIComponent(selected.amendmentId)+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!Array.isArray(result?.items)||!result.items.every(e=>amendValid(e)&&e.amendmentId===selected.amendmentId)||
        !before&&result.items[0]?.sha256!==selected.sha256||result.nextBeforeRevision!==null&&result.nextBeforeRevision!==result.items.at(-1)?.revision)
        throw Error('Reopen the amendment to review its current history.');
      let prior=before??selected.revision+1;
      for(const e of result.items){if(e.revision!==prior-1)throw Error('The amendment revision sequence changed. Reopen the amendment.');prior=e.revision;}
      if(!signal.aborted)setHistory({...result,items:[...(history?.items??[]),...result.items]});
    });
  }
  function baseVersions(){
    run(async signal=>{
      const before=baseHistory?.nextBeforeRevision??null;
      const page=await api.request(path+'/base/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||!page.items.every(baseValid)||page.nextBeforeRevision!==null&&page.nextBeforeRevision!==page.items.at(-1)?.revision||
        !before&&page.items[0]?.sha256!==report.base?.sha256)throw Error('Refresh the current signed base before opening its history.');
      if(!signal.aborted)setBaseHistory({...page,items:[...(baseHistory?.items??[]),...page.items]});
    });
  }
  function close(){setForm('');setDraft(null);setReviewNote('');setEditions(null);}
  function save(action){
    run(async signal=>{
      if(!pending.current){
        let body;
        if(action==='draft')body=amendDraftCommand(draft.base,editions?.items.find(e=>e.id===draft.editionId),draft);
        else if(action==='record')body=recordBaseCommand({job:report.job,base:draft.prior},draft);
        else body={action,expectedRevision:draft.prior.revision,expectedSha256:draft.prior.sha256,reviewNote:amendmentText(reviewNote,500,'the review note')};
        pending.current={action,body:JSON.stringify(body),key:crypto.randomUUID(),endpoint:action==='draft'?path:path+'/base'};
      }
      const command=pending.current;let sent=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen the claim in the current workspace.');
        sent=true;
        const result=await api.request(command.endpoint,{method:'POST',signal,body:command.body,headers:{'content-type':'application/json',
          'x-csrf-token':session.csrfToken,'idempotency-key':command.key}});
        if(command.action==='draft'?!amendValid(result?.event)||result.event.base.sha256!==draft.base.sha256:!baseValid(result?.event)||
          result.event.status!==({record:'recorded',verify:'verified',return:'returned'})[command.action])throw Error('Retry to confirm the recorded amendment evidence.');
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){setUncertain(false);pending.current=null;await load(signal);
          throw Error('The signed base or its sources changed. Cancel the entry and review the current records.');}
        if(sent&&(!e.status||e.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;
        throw e;
      }
      if(signal.aborted)return;
      pending.current=null;setUncertain(false);close();setSelected(null);setBaseHistory(null);await load(signal);
    });
  }
  if(!canRead(ctx))return null;
  return <section className="card padded" aria-label="Customer amendments"><h4>Customer amendments</h4>
    <button type="button" disabled={locked} className="button secondary" onClick={()=>run(async signal=>{await load(signal);if(!signal.aborted){setSelected(null);setBaseHistory(null);}})}>
      {report?'Refresh customer amendments':'Open customer amendments'}</button>
    {busy&&<p role="status">Checking customer amendment records…</p>}{error&&<p role="alert">{error}</p>}
    <AmendmentAuthorityReconciliation {...{api,ctx,claim,path,onSupplement,onFailure}} onAmendment={e=>inspect(e,true)}/>
    {report&&<>
      <p>{report.job.number} · {report.job.name} · Customer {report.job.customerName}</p>
      {report.nativeConversion&&<p>Synthetic converted contract {report.nativeConversion.contractId} · Verification uses the externally signed contract below.</p>}
      {report.base?<AmendmentBaseFacts base={report.base} {...{api,ctx}}/>:<p>No signed base contract has been recorded for this job.</p>}
      {report.base&&!baseHistory&&<button type="button" className="text-button" disabled={locked} onClick={baseVersions}>View signed base history</button>}
      {baseHistory&&<section aria-label="Signed base history"><h5>Signed base history</h5>{baseHistory.items.map(base=><details key={base.sha256}>
        <summary>Base revision {base.revision} · {base.status} · {base.contractReference}</summary><AmendmentBaseFacts {...{api,ctx,base}}/></details>)}
        {baseHistory.nextBeforeRevision&&<button type="button" className="text-button" disabled={locked} onClick={baseVersions}>Load earlier signed bases</button>}</section>}
      {create&&!form&&<button type="button" className="button secondary" disabled={locked} onClick={()=>{setForm('record');setDraft({...blankAmendmentBase(),prior:report.base});}}>Record externally signed base</button>}
      {review&&!form&&<button type="button" className="button secondary" disabled={locked} onClick={()=>{setForm('review');setDraft({prior:report.base});}}>Review signed base</button>}
      {form==='record'&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('record');}}>
        <AmendmentBaseFields job={report.job} {...{api,ctx,draft,setDraft,locked}}/>
        <button className="button primary" disabled={locked}>Save signed base record</button></form>}
      {form==='review'&&<fieldset disabled={locked}><legend>Review external signature evidence for base revision {draft.prior.revision}</legend>
        <label>Base review note<input required maxLength={500} value={reviewNote} onChange={e=>setReviewNote(e.target.value)}/></label>
        <button type="button" className="button primary" onClick={()=>save('verify')}>Verify signed base</button>{' '}
        <button type="button" className="button secondary" onClick={()=>save('return')}>Return signed base</button></fieldset>}
      {create&&report.base?.status==='verified'&&!form&&<button type="button" className="button secondary" disabled={locked} onClick={()=>{
        setForm('draft');setDraft({base:report.base,editionId:'',title:'',description:''});run(signal=>loadEditions(signal));}}>Draft customer amendment</button>}
      {form==='draft'&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('draft');}}><fieldset disabled={locked}>
        <legend>New customer amendment for {draft.base.contractReference}</legend>
        <label>Supplement edition<select required aria-label="Supplement edition" value={draft.editionId} onChange={e=>setDraft({...draft,editionId:e.target.value})}>
          <option value="">Select a saved edition</option>{editions?.items.map(e=><option key={e.id} value={e.id}>{e.title} · Edition {e.revision} · {signedDollars(e.requestedCents)}</option>)}</select></label>
        {editions&&!editions.items.length&&<p>Save a supplement package edition for this claim to use it here.</p>}
        {(!editions||editions.nextAfterId)&&<button type="button" className="text-button" onClick={()=>run(signal=>loadEditions(signal,Boolean(editions)))}>{editions?'Load more supplement editions':'Load supplement editions'}</button>}
        <label>Amendment title<input required maxLength={200} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>Amendment description<input required maxLength={1000} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
        <button className="button primary">Save amendment draft</button>
      </fieldset></form>}
      {form&&!uncertain&&<button type="button" disabled={busy} className="text-button" onClick={close}>Cancel amendment entry</button>}
      {uncertain&&<button type="button" disabled={busy} className="button secondary" onClick={()=>save(pending.current?.action)}>Retry exact amendment entry</button>}
      {report.items.map(e=><p key={e.amendmentId}><button type="button" className="text-button" disabled={locked} onClick={()=>inspect(e)}>Open amendment {e.title}</button></p>)}
      {report.nextAfterId&&<button type="button" disabled={locked} className="button secondary" onClick={()=>run(signal=>load(signal,true))}>Load more customer amendments</button>}
      {selected&&<AmendmentFacts event={selected} {...{api,ctx}}>
        <AmendmentPricing key={selected.amendmentId+'-'+selected.status+'-'+decisionChange} amendment={selected} path={path+'/'+encodeURIComponent(selected.amendmentId)} write={create}
          validEvent={amendValid} onChanged={updatedAmendment}
          {...{api,ctx,onFailure}}/>
        <AmendmentPresentationReview key={selected.sha256} event={selected} path={path+'/'+encodeURIComponent(selected.amendmentId)}
          write={write&&ctx.grants.includes('contracts:accept')} validEvent={amendValid} onChanged={updatedAmendment} {...{api,ctx,onFailure}}/>
        <CustomerAmendmentEditions key={'editions-'+selected.sha256} amendment={selected} path={path+'/'+encodeURIComponent(selected.amendmentId)} write={create} {...{api,ctx,onFailure}}/>
        <AmendmentPresentations key={'presentations-'+selected.sha256+'-'+decisionChange} amendment={selected} path={path+'/'+encodeURIComponent(selected.amendmentId)} write={create}
          onChanged={()=>setPresentationChange(n=>n+1)} {...{api,ctx,onFailure}}/>
        <AmendmentDecisions key={'decisions-'+selected.sha256+'-'+presentationChange} amendment={selected} path={path+'/'+encodeURIComponent(selected.amendmentId)}
          write={create} review={write&&ctx.grants.includes('contracts:accept')} onChanged={()=>setDecisionChange(n=>n+1)} {...{api,ctx,job,onFailure}}/>
        <AmendmentSignedInstruments key={'instruments-'+selected.amendmentId+'-'+decisionChange} amendment={selected} path={path+'/'+encodeURIComponent(selected.amendmentId)}
          write={create} review={write&&ctx.grants.includes('contracts:accept')} {...{api,ctx,job,onFailure}}/>
        {!history&&<button type="button" className="text-button" disabled={locked} onClick={historyPage}>View amendment history</button>}
        {history&&<section aria-label="Amendment revision history"><h6>Amendment revision history</h6>{history.items.map(e=>
          <article key={e.sha256} aria-label={'Amendment revision '+e.revision}><h6>Amendment revision {e.revision}</h6>
            <p>{e.title} · {amendmentStatusNames[e.status]} · Recorded by {e.actor}</p>{e.pricing?<PriceBreakdown pricing={e.pricing}/>:<p>Draft created before pricing.</p>}
            <PresentationReviewFacts event={e}/>{e.acceptedCounter&&<AcceptedCounterFacts counter={e.acceptedCounter}/>}</article>)}
          {history.nextBeforeRevision&&<button type="button" disabled={locked} className="text-button" onClick={historyPage}>Load earlier amendment revisions</button>}</section>}
      </AmendmentFacts>}
    </>}
  </section>;
}
