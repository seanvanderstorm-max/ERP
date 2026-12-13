import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {editionDigest} from './lib/supplement-package-editions.mjs';
import {verifyEditionDecision} from './lib/supplement-edition-review.mjs';
import SupplementExternalSubmission from './SupplementExternalSubmission.jsx';
import SupplementCoverSheet from './SupplementCoverSheet.jsx';

export default function SupplementEditionReview({api,ctx,edition,write,source,lossDate,onFailure}){
  const base='/v1/supplements/'+encodeURIComponent(edition.supplementId),read=base+'/package-editions/'+edition.revision+'/review';
  const [request,setRequest]=useState(0),[state,setState]=useState(null),[reason,setReason]=useState(''),[saving,setSaving]=useState(false);
  const [error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null);
  const key=request+'-'+(source??'');
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  useEffect(()=>{
    const ctrl=new AbortController();
    async function load(){
      try{
        const r=await api.request(read,{signal:ctrl.signal});
        if(!editionDigest(r?.currentSourceSha256)||typeof r.superseded!=='boolean'||(!r.superseded&&r.currentSourceSha256!==edition.sourceSha256))
          throw Error('The current review source could not be verified.');
        if(r.decision!==null)await verifyEditionDecision(r.decision,edition);
        if(!ctrl.signal.aborted)setState({key,result:r});
      }catch(e){if(!ctrl.signal.aborted){setState({key,error:e.message});if(e.status===401||e.status===403)onFailure?.(e);}}
    }
    load();return ()=>ctrl.abort();
  },[api,read,key]);
  const current=state?.key===key?state:null,r=current?.result,decision=r?.decision,stale=r?.superseded;
  const independent=ctx.subject!==edition.actor,canReview=write&&independent&&r&&!decision&&!stale;
  async function submit(choice){
    if(active.current||(!canReview&&!pending.current))return;
    if(!pending.current){
      const text=reason.trim();if(!text||text.length>500){setError('Enter the reason for this decision.');return;}
      const body={editionId:edition.id,editionRevision:edition.revision,editionSha256:edition.sha256,sourceSha256:edition.sourceSha256,decision:choice,reason:text};
      pending.current={key:crypto.randomUUID(),body:JSON.stringify(body),choice};
    }
    const command=pending.current,ctrl=new AbortController();active.current=ctrl;
    setSaving(true);setError('');let sending=false;
    try{
      const session=await api.request('/auth/session',{signal:ctrl.signal});
      if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen this supplement in the current workspace.');
      sending=true;
      const response=await api.request(base+'/package-reviews',{method:'POST',signal:ctrl.signal,
        headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,'idempotency-key':command.key},body:command.body});
      const saved=await verifyEditionDecision(response?.event,edition);
      if(saved.decision!==command.choice||saved.actor!==ctx.subject)throw Error('Retry the same review to verify its result.');
      if(!ctrl.signal.aborted){pending.current=null;setUncertain(false);setReason('');setRequest(n=>n+1);}
    }catch(e){
      if(ctrl.signal.aborted)return;
      if(e.status===409){pending.current=null;setUncertain(false);setRequest(n=>n+1);setError('The source or review changed. Check the current decision before continuing.');}
      else{if(sending&&(!e.status||e.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;
        setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}
    }finally{if(active.current===ctrl){active.current=null;setSaving(false);}}
  }
  return <section aria-label="Independent edition review"><h5>Independent edition review</h5>
    <button className="button secondary" disabled={!current||saving||uncertain} onClick={()=>{setError('');setRequest(n=>n+1);}}>Refresh edition review</button>
    {(!current||saving)&&<p role="status">Checking edition review…</p>}{(error||current?.error)&&<p role="alert">{error||current.error}</p>}
    {r&&<>
      {stale&&<p>Edition {edition.revision} has been superseded. Its review belongs to the saved source.</p>}
      {decision?<><p><strong>{decision.decision==='approve'?'Approved for internal use':'Returned for changes'} · Edition {edition.revision}</strong></p>
        <p>{decision.reason}</p><p>Reviewer {decision.actor} · {new Date(decision.createdAt).toLocaleString()}</p></>:
        <p>{stale?'No decision was recorded on this edition.':independent?'Awaiting independent review.':'Another team member must review the edition you prepared.'}</p>}
      {canReview&&!uncertain&&<div className="protected-form">
        <label>Reviewer reason<textarea maxLength={500} required disabled={saving} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <div className="row-actions"><button className="button primary" disabled={saving||!reason.trim()} onClick={()=>submit('approve')}>Approve package edition</button>
          <button className="button secondary" disabled={saving||!reason.trim()} onClick={()=>submit('return')}>Return for changes</button></div>
      </div>}
    </>}
    {uncertain&&<button className="button primary" disabled={saving} onClick={()=>submit()}>Retry exact review decision</button>}
    {r&&!stale&&decision?.decision==='approve'&&(!source||source===edition.sourceSha256)&&<SupplementCoverSheet key={decision.sha256} {...{api,ctx,edition,decision,onFailure}}/>}
    {r&&<SupplementExternalSubmission {...{api,ctx,edition,decision,write,stale,source,lossDate,onFailure}}/>}
  </section>;
}
