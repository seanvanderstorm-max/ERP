import React,{useState} from 'react';
import {SignatureEvidenceFields} from './AmendmentBase.jsx';
import {blankSourceEvidence} from './lib/collection-disputes.mjs';
import {revisePromiseCommand} from './lib/collection-promises.mjs';
import {same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {centsToDollars} from './lib/supplement-format.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export default function CollectionPromiseRevision({api,ctx,job,path,detail,refresh,onFailure}){
  const p=detail.promise,c=detail.revisionCapacity,action=useAmendmentAction({api,ctx,path:path+'/'+p.promiseId,onFailure}),[draft,setDraft]=useState(null);
  if(!detail.canRevise)return null;
  function start(){setDraft({promisedBy:p.current.promisedBy,amount:centsToDollars(p.current.promisedCents),expectedDate:p.current.expectedDate,promiseDate:'',
    sourceKind:p.current.sourceKind,sourceReference:'',attach:false,evidence:blankSourceEvidence(),reason:''});}
  const set=(key,v)=>setDraft(d=>({...d,[key]:v})),today=submissionCalendarDate(Date.now(),'America/Chicago');
  function save(e){
    e.preventDefault();action.commit(()=>revisePromiseCommand(detail,draft,today),(resp,c)=>{
      const v=resp?.event,d=v?.data,t=d?.terms;return validPin(v)&&v.action==='revise'&&v.promiseId===p.promiseId&&v.jobId===job.id&&v.previousSha256===c.expectedSha256&&v.revision===c.expectedRevision+1&&
        same(d.prior,p.current.event)&&d.reason===c.reason&&['promisedBy','promisedCents','promiseDate','expectedDate','sourceKind','sourceReference','evidence'].every(k=>same(t[k],c[k]));
    },(_,signal)=>refresh(signal,p.promiseId),signal=>refresh(signal,p.promiseId));
  }
  return draft?<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Revised payment promise</legend>
    <p>Payer maximum {signedDollars(c.payerMaximumCents)}{c.disputeMaximumCents!==null&&<> · Dispute maximum {signedDollars(c.disputeMaximumCents)}</>}</p>
    <p>Revised promise limit {signedDollars(c.maximumCents)} · Minimum {signedDollars(c.minimumCents)}</p>
    {!c.sourceCurrent&&<p>The invoice has a newer or pending edition. The revised promise can keep or reduce the current amount.</p>}
    <label>Revised promisor<input required maxLength={200} value={draft.promisedBy} onChange={e=>set('promisedBy',e.target.value)}/></label>
    <label>Revised promise amount<input required maxLength={18} inputMode="decimal" value={draft.amount} onChange={e=>set('amount',e.target.value)}/></label>
    <label>Renegotiation date<input required type="date" min={p.current.promiseDate} max={today} value={draft.promiseDate} onChange={e=>set('promiseDate',e.target.value)}/></label>
    <label>Revised expected payment date<input required type="date" min={draft.promiseDate} value={draft.expectedDate} onChange={e=>set('expectedDate',e.target.value)}/></label>
    <label>Revised promise source type<select aria-label="Revised promise source type" value={draft.sourceKind} onChange={e=>set('sourceKind',e.target.value)}><option value="conversation">Conversation</option><option value="written">Written</option></select></label>
    <label>Revised promise source reference<input required maxLength={200} value={draft.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
    <label><input type="checkbox" checked={draft.attach} onChange={e=>set('attach',e.target.checked)}/>Attach revised promise evidence</label>
    {draft.attach&&<SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Revised promise evidence source" requireExternalHash={false} documentLabel="Revised promise document" versionLabel="Revised promise document version"/>}
    <label>Renegotiation reason<textarea required maxLength={1000} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>
  </fieldset>{action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact promise revision':'Save revised promise'}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel promise revision</button></form>:
    <button className="text-button" type="button" onClick={start}>Revise payment promise</button>;
}
