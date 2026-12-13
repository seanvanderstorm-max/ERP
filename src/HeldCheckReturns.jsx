import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {returnCommand,validReturnRegister} from './lib/held-check-returns.mjs';
import {verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {SignatureEvidenceFields} from './AmendmentBase.jsx';
import {EvidenceFacts} from './CollectionDisputeInvoice.jsx';

const blank=action=>({action,returnDate:'',returnedBy:'',reason:'',sourceReference:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
export default function HeldCheckReturns({api,ctx,claim,job,check,onFailure,onChange,initial}){
  const path='/v1/claims/'+claim.id+'/held-checks/'+check.checkId+'/returns',action=useAmendmentAction({api,ctx,path,onFailure});
  const [report,setReport]=useState(initial??null),[draft,setDraft]=useState(null);
  useEffect(()=>{if(initial){setReport(initial);setDraft(null);}},[initial]);
  function set(k,v){setDraft(d=>({...d,[k]:v}));}
  async function load(signal){
    const r=await api.request(path,{signal});
    if(!validReturnRegister(r,claim,check)||!await verifyCollectionEvidenceHistory(r.events))throw Error('Refresh the check to verify its bank return history.');
    if(!signal.aborted){setReport(r);setDraft(null);}
  }
  function submit(e){
    e.preventDefault();action.commit(()=>returnCommand(report,draft),(r,cmd)=>{
      const v=r?.event,d=v?.data;if(!d||v.action!==cmd.action||v.revision!==cmd.expectedRevision+1||v.previousSha256!==cmd.expectedSha256||
        v.claimId!==claim.id||v.checkId!==check.checkId||v.jobId!==job.id||v.branchId!==job.branchId||v.financialEffect!=='none'||
        d.reason!==cmd.reason||d.sourceReference!==cmd.sourceReference||!same(d.evidence,cmd.evidence))return false;
      return cmd.action==='record_return'?d.check.sha256===cmd.checkSha256&&d.check.revision===cmd.checkRevision&&d.returnDate===cmd.returnDate&&d.returnedBy===cmd.returnedBy:
        d.original?.sha256===cmd.returnSha256&&same(d.check,report.active.check);
    },async(_,signal)=>{await load(signal);await onChange?.(signal);},load);
  }
  const active=report?.active;
  return <section className="card padded" aria-label="Bank-returned check"><h4>Bank-returned check</h4>
    <button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(load)}>{report?'Refresh bank return record':'Open bank return record'}</button>
    {action.error&&<p role="alert">{action.error}</p>}
    {report&&<><p>{check.checkReference} · Current held balance {signedDollars(report.check.remainingCents)}</p>
      {active?<><p>Returned check face {signedDollars(active.check.faceCents)}</p><p>{active.returnDate} · {active.returnedBy} · {active.reason}</p>
        <p>Notice {active.sourceReference}</p><EvidenceFacts evidence={active.evidence} {...{api,ctx,job}}/></>:<p>No active bank return recorded for this instrument.</p>}
      {report.canManage&&!draft&&<button className="button secondary" type="button" disabled={action.locked} onClick={()=>setDraft(active?
        {...blank('void_return'),returnSha256:active.event.sha256}:blank('record_return'))}>{active?'Correct bank return':'Record bank return'}</button>}
      {draft&&<form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{active?'Correct the bank return observation':'Returned instrument notice'}</legend>
        {draft.action==='record_return'&&<><label>Bank return date<input required type="date" min={check.checkDate} max={promiseDay()} value={draft.returnDate} onChange={e=>set('returnDate',e.target.value)}/></label>
          <label>Returned by<input required maxLength={200} value={draft.returnedBy} onChange={e=>set('returnedBy',e.target.value)}/></label></>}
        <label>Bank return reason<input required maxLength={500} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>
        <label>Bank return source<input required maxLength={200} value={draft.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
        <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Bank return evidence source" documentLabel="Bank notice job document" versionLabel="Bank notice document version" requireExternalHash={false}/>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact return entry':active?'Confirm bank return correction':'Save bank return'}</button>
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel return entry</button></form>}
      {report.events.length>0&&<details><summary>Bank return history</summary>{report.events.map(v=><article key={v.id}><h5>{v.action==='record_return'?'Return recorded':'Return corrected'} · revision {v.revision}</h5>
        {v.action==='record_return'&&<p>{v.data.returnDate} · {v.data.returnedBy} · Returned check face {signedDollars(v.data.check.faceCents)}</p>}
        <p>{v.data.reason} · {v.data.sourceReference} · {v.actor}</p><EvidenceFacts evidence={v.data.evidence} {...{api,ctx,job}}/><code>{eventPin(v).sha256}</code></article>)}</details>}
    </>}
  </section>;
}
