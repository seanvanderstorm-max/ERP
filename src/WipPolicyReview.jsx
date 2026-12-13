import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {policyMethods,policyPath} from './lib/wip-policy.mjs';
import {reviewPolicyCommand,reviewStates,validReviewReport} from './lib/wip-policy-review.mjs';
import {validDueDate} from './lib/claim-worksheet-questions.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {validPin} from './lib/collection-applications.mjs';

export function PolicyReviewFacts({review:r}){
  return <><p>{r.decision==='approve'?'Approved':'Returned'} by {r.actor} · {new Date(r.createdAt).toLocaleString()}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{r.reason}</p><p>Independent review SHA-256 <code>{r.sha256}</code></p></>;
}
export default function WipPolicyReview({api,ctx,branch,latest,onFailure}){
  const path=policyPath(branch)+'/'+latest.policyId+'/reviews',action=useAmendmentAction({api,ctx,path,onFailure});
  const [report,setReport]=useState(null),[date,setDate]=useState(promiseDay),[edition,setEdition]=useState(String(latest.revision)),[note,setNote]=useState('');
  async function load(signal,rev,cutoff){
    if(!validDueDate(cutoff)||!Number.isSafeInteger(rev)||rev<1||rev>latest.revision)throw Error('Choose a valid cutoff date and a saved policy edition.');
    const q=new URLSearchParams({asOfDate:cutoff,policyRevision:String(rev)}),r=await api.request(path+'?'+q,{signal});
    if(!await validReviewReport(r,latest,rev,cutoff,ctx.subject))throw Error('The proposal, independent decision and effective policy could not be verified. Reopen the policy.');
    if(!signal.aborted){setReport(r);setNote('');}
  }
  function save(e){
    e.preventDefault();const button=e.nativeEvent.submitter,decision=button?.value;
    action.commit(()=>reviewPolicyCommand(report,decision,note,ctx.subject),(response,c)=>{
      const v=response?.event;return validPin(v)&&v.action===c.action&&v.branchId===branch&&v.policyId===latest.policyId&&v.actor!==latest.actor&&v.policy?.revision===c.policyRevision&&
        v.policy.sha256===c.policySha256&&v.decision===c.decision&&v.reason===c.reason;
    },(_,s)=>load(s,report.selected.policy.revision,report.asOfDate),s=>load(s,report.selected.policy.revision,report.asOfDate));
  }
  const selected=report?.selected,p=selected?.policy,d=p?.data,effective=report?.effective;
  const changed=report&&(report.asOfDate!==date||String(p.revision)!==edition);
  return <section aria-label="Policy approval and eligibility"><h5>Policy approval and eligibility</h5>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>load(s,Number(edition),date));}}><fieldset disabled={action.locked}><legend>Policy eligibility at a cutoff</legend>
      <label>Policy eligibility cutoff<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
      <label>Policy edition to inspect<input type="number" required min={1} max={latest.revision} value={edition} onChange={e=>setEdition(e.target.value)}/></label></fieldset>
      <button className="button secondary" disabled={action.locked}>{report?'Check policy eligibility':'Open policy review'}</button></form>
    {action.error&&<p role="alert">{action.error}</p>}{changed&&<p role="status">Check policy eligibility to review the new date or edition.</p>}
    {report&&!changed&&<><section aria-label="Selected policy review"><h6>Selected policy review</h6>
      <p>{d.name} · Edition {p.revision} · {reviewStates[selected.status]} at {report.asOfDate}</p>
      <p>{policyMethods[d.method]} · Effective {d.effectiveDate} · Review through {d.reviewDate} · Prepared by {p.actor}</p>
      <p>Proposal SHA-256 <code>{p.sha256}</code></p>{selected.review?<PolicyReviewFacts review={selected.review}/>:<p>Awaiting independent decision.</p>}
      {p.actor===ctx.subject&&!selected.review&&<p>Another authorized reviewer must decide this proposal.</p>}
      {report.canReview&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Independent decision on edition {p.revision}</legend>
        <label>Policy review reason<textarea required maxLength={1000} rows={3} value={note} onChange={e=>setNote(e.target.value)}/></label></fieldset>
        {report.canApprove&&<button type="submit" value="approve" className="button primary" disabled={action.busy}>Approve policy edition</button>}
        <button type="submit" value="return" className="button secondary" disabled={action.busy}>Return policy edition</button></form>}</section>
      <section aria-label="Effective policy at cutoff"><h6>Effective policy at cutoff</h6>{effective?<><p>{effective.policy.data.name} · Edition {effective.policy.revision} · {policyMethods[effective.policy.data.method]}</p>
        <p>Effective {effective.policy.data.effectiveDate} · Review through {effective.policy.data.reviewDate} · Cutoff {report.asOfDate}</p>
        <p>Approved policy SHA-256 <code>{effective.policy.sha256}</code></p><PolicyReviewFacts review={effective.review}/></>:<p>No approved edition is effective on {report.asOfDate}.</p>}</section></>}
  </section>;
}
