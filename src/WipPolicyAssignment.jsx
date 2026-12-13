import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {assignmentPage,assignmentsPath,assignPolicyCommand,authenticAssignment,basisMessages,validAssignmentView,verifiedAssignmentLinks} from './lib/wip-policy-assignment.mjs';
import {authenticFact,authenticJobBase} from './lib/wip-contract-facts.mjs';
import {authenticObligation,verifyObligationSource} from './lib/wip-obligations.mjs';
import {authenticPolicy,policyMethods,policyPath,verifyPolicyPage} from './lib/wip-policy.mjs';
import {authenticPolicyReview,validReviewReport} from './lib/wip-policy-review.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {validDueDate} from './lib/claim-worksheet-questions.mjs';
import {validPin} from './lib/collection-applications.mjs';
import {SignedContractFacts} from './JobSignedContract.jsx';
import {PolicyFacts} from './WipPolicyLibrary.jsx';
import {PolicyReviewFacts} from './WipPolicyReview.jsx';
import WipApprovedPriceBridge from './WipApprovedPriceBridge.jsx';
import WipCostInventory from './WipCostInventory.jsx';
import WipCostClassification from './WipCostClassification.jsx';
import WipWorkpaperForecast from './WipWorkpaperForecast.jsx';
import WipMarginMovement from './WipMarginMovement.jsx';
import WipLossReview from './WipLossReview.jsx';
import WipObligationAcceptances from './WipObligationAcceptances.jsx';
import WipEarnedWorkMeasurement from './WipEarnedWorkMeasurement.jsx';
import WipBillingReconciliation from './WipBillingReconciliation.jsx';
import WipSubcontractRetainageComparison from './WipSubcontractRetainageComparison.jsx';
import WipContractPosition from './WipContractPosition.jsx';

function SavedAssignment({api,ctx,job,edition:e,onFailure}){
  const action=useAmendmentAction({api,ctx,path:e.review.apiPath,onFailure}),[sources,setSources]=useState(null);
  async function open(signal){
    const [b,f,o,p,rv]=await Promise.all([e.base,e.facts,e.obligations,e.policy,e.review].map(pin=>api.request(pin.apiPath,{signal})));
    const data={base:b?.base,fact:f?.event,obligation:o?.event,policy:p?.event,review:rv?.selected?.review};
    if(!await authenticJobBase(data.base,job)||data.base.status!=='verified'||data.base.evidenceRestricted||!await authenticFact(data.fact,job)||!await authenticObligation(data.obligation,job)||
      !await verifyObligationSource(data.obligation,data.fact,job)||!await authenticPolicy(data.policy,job.branchId,e.policy.policyId)||
      !await authenticPolicyReview(data.review,data.policy)||!verifiedAssignmentLinks(e,data))throw Error('The assignment sources could not be verified against the retained edition.');
    if(!signal.aborted)setSources(data);
  }
  return <section aria-label={'Saved assignment edition '+e.revision}><h5>Assignment edition {e.revision} · {e.cutoff}</h5>
    <p>{e.base.contractReference} · {e.policy.name} · {policyMethods[e.policy.method]} · Policy edition {e.policy.revision}</p>
    <p>Assigned by {e.actor} · Policy approved by {e.review.actor} · Contract facts revision {e.facts.revision} · Obligation revision {e.obligations.revision}</p>
    {e.reason&&<p>Assignment revision reason · {e.reason}</p>}<p>Assignment SHA-256 <code>{e.sha256}</code></p>
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(open)}>Open assignment sources</button>
    {action.error&&<p role="alert">{action.error}</p>}{sources&&<section aria-label="Retained assignment sources"><h6>Retained assignment sources</h6>
      <SignedContractFacts {...{api,ctx}} base={sources.base} cited/>
      <p>Contract facts revision {sources.fact.revision} · <code>{sources.fact.sha256}</code></p>
      {sources.obligation.data.obligations.map(o=><div key={o.code}><strong>{o.code} · {o.title}</strong><p style={{whiteSpace:'pre-wrap'}}>{o.description}</p>
        {o.workCodes.map(k=>{const c=sources.fact.data.clauses.find(v=>v.code===k);return <p key={k} style={{whiteSpace:'pre-wrap'}}>{k} · {c.locator} · {c.wording}</p>;})}</div>)}
      <p>Obligation edition SHA-256 <code>{sources.obligation.sha256}</code></p><PolicyFacts edition={sources.policy}/><PolicyReviewFacts review={sources.review}/>
    </section>}</section>;
}
function Cutoff({api,ctx,job,r,reload,onFailure}){
  const path=assignmentsPath(job)+'/'+r.cutoff,action=useAmendmentAction({api,ctx,path,onFailure});
  const [page,setPage]=useState(null),[selected,setSelected]=useState(''),[review,setReview]=useState(null),[reason,setReason]=useState('');
  const [rev,setRev]=useState(String(r.revision||1)),[historical,setHistorical]=useState(null);
  async function policies(signal,more){
    const after=more?page.nextAfterId:null,q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
    const result=await api.request(policyPath(job.branchId)+'?'+q,{signal});
    if(!await verifyPolicyPage(result,job.branchId,after,25))throw Error('The branch policy families could not be verified.');
    if(!signal.aborted){setPage({...result,items:[...(more?page.items:[]),...result.items]});if(!more){setSelected('');setReview(null);}}
  }
  async function lookup(signal){
    const p=page?.items.find(v=>v.policyId===selected);if(!p)throw Error('Choose a branch policy family.');
    const result=await api.request(policyPath(job.branchId)+'/'+p.policyId+'/reviews?asOfDate='+r.cutoff,{signal});
    if(!await validReviewReport(result,p,p.revision,r.cutoff,ctx.subject))throw Error('Refresh the policy choices and verify this cutoff again.');
    if(!signal.aborted)setReview(result);
  }
  async function openVersion(signal){
    const n=Number(rev);if(!Number.isSafeInteger(n)||n<1||n>r.revision)throw Error('Choose a saved assignment edition.');
    const result=await api.request(path+'/revisions/'+n,{signal});if(!await authenticAssignment(result?.event,job,r.cutoff)||result.event.revision!==n)throw Error('The selected assignment edition could not be verified.');
    if(!signal.aborted)setHistorical(result.event);
  }
  function submit(e){
    e.preventDefault();action.commit(()=>assignPolicyCommand(r,review,reason),(resp,c)=>{
      const v=resp?.event;return validPin(v)&&v.action===c.action&&v.jobId===job.id&&v.branchId===job.branchId&&v.cutoff===r.cutoff&&v.revision===c.expectedRevision+1&&
        v.previousSha256===c.expectedSha256&&v.obligations?.sha256===c.obligationsSha256&&v.policy?.sha256===c.policySha256&&v.review?.sha256===c.reviewSha256&&v.reason===c.reason;
    },async(_,signal)=>reload(signal,r.cutoff),s=>reload(s,r.cutoff));
  }
  const eff=review?.effective,allowed=eff&&eff.policy.data.reviewDate>=r.today;
  return <section aria-label={'WIP cutoff '+r.cutoff}><h5>WIP cutoff {r.cutoff}</h5><p>{basisMessages[r.basisStatus]}</p>
    {r.unassignedCount!==null&&<p>Unassigned work components · {r.unassignedCount}</p>}{r.base&&<p>Current signed basis · {r.base.contractReference} · Revision {r.base.revision}</p>}
    {r.latest&&<SavedAssignment key={r.latest.sha256} {...{api,ctx,job,onFailure}} edition={r.latest}/>}
    {r.latestRestricted&&<p>Access to the private signed source is required to view the retained assignment.</p>}
    {action.error&&<p role="alert">{action.error}</p>}
    {r.canAssign&&<><button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(s=>policies(s,false))}>{page?'Refresh policy families':'Browse branch policy families'}</button>
      {page&&<><label>Policy family to assign<select required aria-label="Policy family to assign" value={selected} onChange={e=>{setSelected(e.target.value);setReview(null);}}>
        <option value="">Choose a branch policy</option>{page.items.map(p=><option key={p.policyId} value={p.policyId}>{p.data.name} · Latest edition {p.revision}</option>)}</select></label>
        {page.nextAfterId&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>policies(s,true))}>Load more policy families</button>}
        <button className="button secondary" type="button" disabled={!selected||action.locked} onClick={()=>action.run(lookup)}>Check approved policy for cutoff</button></>}
      {review&&(eff?<section aria-label="Eligible policy evidence"><p>{eff.policy.data.name} · Policy edition {eff.policy.revision} · {policyMethods[eff.policy.data.method]}</p>
        <p>Review through {eff.policy.data.reviewDate} · Approved by {eff.review.actor}</p>{!allowed&&<p>The policy has passed its review-through date. A new assignment requires a current approval.</p>}
        {allowed&&<form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>Assign this reviewed policy</legend>
          {r.revision>0&&<label>Assignment revision reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}</fieldset>
          <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact assignment':'Assign policy to cutoff'}</button></form>}</section>:
        <p>No approved edition of the selected policy is effective at this cutoff.</p>)}</>}
    {r.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(openVersion);}}><fieldset disabled={action.locked}><legend>Saved assignment history</legend>
      <label>Assignment edition to open<input required type="number" min={1} max={r.revision} value={rev} onChange={e=>{setRev(e.target.value);setHistorical(null);}}/></label></fieldset>
      <button className="text-button" disabled={action.locked}>Open assignment edition</button></form>}
    {historical&&<section aria-label="Historical WIP assignment"><SavedAssignment key={historical.sha256} {...{api,ctx,job,onFailure}} edition={historical}/></section>}
    <WipApprovedPriceBridge {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipCostInventory {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipCostClassification {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipWorkpaperForecast {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipMarginMovement {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipLossReview {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipObligationAcceptances {...{api,ctx,job,onFailure}} cutoff={r.cutoff} maxAssignment={r.revision}/>
    <WipEarnedWorkMeasurement {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipBillingReconciliation {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipSubcontractRetainageComparison {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
    <WipContractPosition {...{api,ctx,job,onFailure}} cutoff={r.cutoff}/>
  </section>;
}
export default function WipPolicyAssignment({api,ctx,job,onFailure}){
  const path=assignmentsPath(job),action=useAmendmentAction({api,ctx,path,onFailure}),[day,setDay]=useState(promiseDay),[view,setView]=useState(null),[page,setPage]=useState(null),[trail,setTrail]=useState([null]);
  async function open(signal,cutoff){
    if(!validDueDate(cutoff)||cutoff>promiseDay())throw Error('Choose an actual accounting cutoff through today.');
    const r=await api.request(path+'/'+cutoff,{signal});if(!await validAssignmentView(r,job,cutoff))throw Error('The workpaper cutoff and its assigned sources could not be verified.');
    if(!signal.aborted){setDay(cutoff);setView(r);}
  }
  async function browse(signal,cursors){
    const before=cursors.at(-1),q=new URLSearchParams({limit:'25'});if(before)q.set('beforeCutoff',before);
    const r=await api.request(path+'?'+q,{signal});if(!assignmentPage(r,before,25))throw Error('The job cutoff list could not be verified.');
    if(!signal.aborted){setPage(r);setTrail(cursors);}
  }
  return <section aria-label="WIP policy assignment"><h4>WIP policy assignment</h4>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>open(s,day));}}><fieldset disabled={action.locked}><legend>Choose a job cutoff</legend>
      <label>Workpaper cutoff date<input type="date" required max={promiseDay()} value={day} onChange={e=>{setDay(e.target.value);setView(null);}}/></label></fieldset>
      <button className="button secondary" disabled={action.locked}>Open WIP cutoff</button></form>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,[null]))}>Browse saved WIP cutoffs</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<><ul>{page.items.map(v=><li key={v.cutoff}><button type="button" className="text-button" onClick={()=>action.run(s=>open(s,v.cutoff))}>Open cutoff {v.cutoff}</button>
      {v.restricted?' · Private source access required':' · '+v.policyName+' · '+policyMethods[v.method]} · Assignment {v.revision}</li>)}</ul>
      {!page.items.length&&<p>No saved WIP cutoffs on this page.</p>}{(page.nextBeforeCutoff||trail.length>1)&&<nav aria-label="WIP cutoff pages">
        <button type="button" className="text-button" disabled={action.locked||trail.length<2} onClick={()=>action.run(s=>browse(s,trail.slice(0,-1)))}>Newer cutoffs</button>
        <button type="button" className="text-button" disabled={action.locked||!page.nextBeforeCutoff} onClick={()=>action.run(s=>browse(s,[...trail,page.nextBeforeCutoff]))}>Older cutoffs</button></nav>}</>}
    {view&&<Cutoff key={view.cutoff+'/'+(view.sha256??'')+'/'+(view.obligations?.sha256??'')} {...{api,ctx,job,onFailure}} r={view} reload={open}/>}</section>;
}
