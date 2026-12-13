import React,{useState} from 'react';
import {SignatureEvidenceFields} from './AmendmentBase.jsx';
import {EvidenceFacts} from './CollectionDisputeInvoice.jsx';
import {blankSourceEvidence} from './lib/collection-disputes.mjs';
import {disputeDispositions,resolutionCommand} from './lib/collection-dispute-resolution.mjs';
import {validPin,same} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

function DecisionEvidence({item,api,ctx,job}){
  return <><p style={{whiteSpace:'pre-wrap'}}>{item.reason}</p><p>Source {item.sourceReference} · Recorded by {item.actor} · {new Date(item.createdAt).toLocaleString()}</p>
    <EvidenceFacts evidence={item.evidence} {...{api,ctx,job}}/></>;
}
export default function CollectionDisputeResolution({api,ctx,job,path,detail,refresh,onFailure}){
  const d=detail.dispute,s=detail.resolution,action=useAmendmentAction({api,ctx,path:path+'/'+d.disputeId,onFailure}),[draft,setDraft]=useState(null);
  if(!s)return null;
  const row=draft?.resolutionId?s.items.find(v=>v.resolutionId===draft.resolutionId):null,isReopen=!!row,heading=isReopen?'Reopening':'Resolution',today=submissionCalendarDate(Date.now(),'America/Chicago');
  const set=(key,v)=>setDraft(f=>({...f,[key]:v}));
  function begin(r){setDraft({action:r?'reopen_resolution':'record_resolution',resolutionId:r?.resolutionId??null,amount:'',date:'',disposition:'',reason:'',sourceReference:'',evidence:blankSourceEvidence()});}
  function save(e){
    e.preventDefault();action.commit(()=>resolutionCommand(detail,draft,today),(response,c)=>{
      const e=response?.event;if(!validPin(e)||e.jobId!==job.id||e.disputeId!==d.disputeId||e.action!==c.action||e.previousSha256!==c.expectedSha256||e.revision!==c.expectedRevision+1)return false;
      const keys=c.action==='record_resolution'?['resolvedDate','disposition']:['reopenedDate','resolutionId','resolutionSha256'];
      return e.data[c.action==='record_resolution'?'resolutionId':'reopenId']===e.id&&[...keys,'amountCents','sourceReference','reason','evidence'].every(k=>same(e.data[k],c[k]));
    },(_,signal)=>refresh(signal),refresh);
  }
  const editor=draft&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>{isReopen?'Reopen some or all of this resolution':'Record a sourced resolution'}</legend>
      {isReopen&&<p>Resolution revision {row.event.revision} · Current payer headroom for reopening {signedDollars(detail.reopenAvailableCents)}</p>}
      <label>{isReopen?'Reopened amount':'Resolved amount'}<input required inputMode="decimal" maxLength={18} value={draft.amount} onChange={e=>set('amount',e.target.value)}/></label>
      <label>{isReopen?'Reopened date':'Resolution date'}<input type="date" required min={row?.resolvedDate??d.disputedDate} max={today} value={draft.date} onChange={e=>set('date',e.target.value)}/></label>
      {!isReopen&&<label>Resolution disposition<select aria-label="Resolution disposition" value={draft.disposition} required onChange={e=>set('disposition',e.target.value)}><option value="">Select a disposition</option>
        {Object.entries(disputeDispositions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      <label>{heading} reason<textarea required maxLength={1000} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>
      <label>{heading} source<input required maxLength={200} value={draft.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
      <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label={heading+' evidence source'} requireExternalHash={false} documentLabel={heading+' evidence document'} versionLabel={heading+' evidence version'}/>
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact dispute decision':isReopen?'Save dispute reopening':'Save dispute resolution'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel dispute decision</button></form>;
  return <section aria-label="Dispute resolution"><h5>Dispute resolution</h5>
    <p>Original dispute {signedDollars(d.amountCents)} · {d.payer.payerName} · {d.invoice.invoiceReference}</p><p>Resolved amount {signedDollars(s.resolvedCents)}</p><p>Still disputed {signedDollars(s.remainingCents)}</p>
    {detail.canResolve&&!draft&&<button type="button" className="text-button" onClick={()=>begin(null)}>Resolve disputed amount</button>}
    {s.items.map(v=><article key={v.resolutionId} aria-label={'Dispute resolution '+v.event.revision}><h6>Resolution revision {v.event.revision}</h6>
      <p>{disputeDispositions[v.disposition]} · {signedDollars(v.amountCents)} · {v.resolvedDate}</p><p>Remaining resolved {signedDollars(v.remainingResolvedCents)} · Reopened {signedDollars(v.reopenedCents)}</p>
      <DecisionEvidence item={v} {...{api,ctx,job}}/>{v.reopenings.map(r=><div key={r.reopenId}><strong>Reopened {signedDollars(r.amountCents)} · {r.reopenedDate}</strong><DecisionEvidence item={r} {...{api,ctx,job}}/></div>)}
      {detail.canReopen&&v.remainingResolvedCents!=='0'&&!draft&&<button type="button" className="text-button" onClick={()=>begin(v)}>Reopen resolved amount</button>}
      {row?.resolutionId===v.resolutionId&&editor}
    </article>)}
    {!isReopen&&editor}
    {action.error&&<p role="alert">{action.error}</p>}
  </section>;
}
