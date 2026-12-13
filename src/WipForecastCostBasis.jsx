import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {basisAssessmentPath,basisIssues,displayBasisPoints,verifiedCostBasis} from './lib/wip-forecast-cost-basis.mjs';
import {costCategories,costLabel} from './lib/wip-cost-inventory.mjs';
import {verifiedAdjustment} from './lib/wip-cost-adjustments.mjs';
import {authenticPolicy,policyMethods} from './lib/wip-policy.mjs';
import {dispositions} from './lib/wip-cost-classification.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {readCost,CostEvidence} from './WipCostInventory.jsx';
import {PolicyFacts} from './WipPolicyLibrary.jsx';
import {CommitmentGroups} from './WipWorkpaperForecast.jsx';
import {SignedEvidenceSource} from './AmendmentBase.jsx';

export default function WipForecastCostBasis({api,ctx,job,cutoff,onFailure,forecast}){
  const path=basisAssessmentPath(job,cutoff,forecast.revision),action=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[cat,setCat]=useState(null),[opened,setOpened]=useState(null);
  async function load(signal){
    const v=await api.request(path,{signal});if(!await verifiedCostBasis(v,job,cutoff,forecast))throw Error('The eligible cost basis, forecast edition and progress calculation could not be verified.');
    if(!signal.aborted){setR(v);setCat(null);setOpened(null);}
  }
  async function openSource(signal,s){const proof=await readCost(api,job,cutoff,s,signal);if(!signal.aborted)setOpened({proof});}
  async function openPolicy(signal){const p=r.assessment.policy,v=await api.request(p.apiPath,{signal});if(!await authenticPolicy(v?.event,job.branchId,p.policyId)||!same(eventPin(v.event),eventPin(p)))throw Error('The original policy edition could not be verified.');if(!signal.aborted)setOpened({policy:v.event});}
  async function openAdjustment(signal,p){const v=await api.request(p.apiPath,{signal});if(!await verifiedAdjustment(v?.event,job,cutoff)||!same(eventPin(v.event),eventPin(p)))throw Error('The indicated cost adjustment differs from its original evidence.');if(!signal.aborted)setOpened({adjustment:v.event});}
  const a=r?.assessment,line=a?.categories.find(v=>v.category===cat);
  return <section aria-label="Forecast cost basis"><h6>Forecast cost basis</h6><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(load)}>{r?'Refresh forecast cost basis':'Assess forecast cost basis'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r?.restricted&&<p>Additional access is required to assess the selected forecast’s cost evidence.</p>}
    {a&&<><p>{policyMethods[a.method]} · Forecast edition {a.forecast.revision} · Cutoff {a.cutoff}</p><dl>
      <dt>Eligible actual cost</dt><dd>{signedDollars(a.eligibleActualCents)}</dd><dt>Eligible forecast cost</dt><dd>{signedDollars(a.eligibleForecastCents)}</dd>
      <dt>Calculated cost progress</dt><dd>{displayBasisPoints(a.progressBasisPoints)}</dd><dt>Gross actual cost</dt><dd>{signedDollars(a.grossActualCents)}</dd><dt>Gross forecast cost</dt><dd>{signedDollars(a.grossForecastCents)}</dd></dl>
      {a.exceptions.length>0&&<ul aria-label="Forecast basis exceptions">{a.exceptions.map(v=><li key={v.code}><strong>{basisIssues[v.code]}</strong> · {v.severity==='blocking'?'Measurement unavailable':'Review required'}
        {v.amountCents!==null&&' · '+signedDollars(v.amountCents)}<p>{v.message}</p><code>{v.code}</code></li>)}</ul>}
      <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(openPolicy)}>Open cost basis policy</button>
      <table><caption>Eligible progress basis by category</caption><thead><tr><th>Category</th><th>Eligible actual cost</th><th>Eligible estimated final cost</th></tr></thead><tbody>
        {a.categories.map(v=><tr key={v.category}><th scope="row"><button className="text-button" type="button" onClick={()=>{setCat(v.category);setOpened(null);}}>Inspect cost basis {costCategories[v.category]}</button></th>
          <td>{signedDollars(v.eligibleActualCents)}</td><td>{signedDollars(v.eligibleForecastCents)}</td></tr>)}</tbody></table>
      {line&&<section aria-label={'Cost basis sources '+costCategories[line.category]}><h6>{costCategories[line.category]} sources</h6><p style={{whiteSpace:'pre-wrap'}}>{line.basis}</p>
        <p>Eligible commitments {signedDollars(line.eligibleCommitmentCents)} · Eligible remaining estimate {signedDollars(line.eligibleRemainingEstimateCents)} · Eligible overlap removed {signedDollars(line.eligibleOverlapCents??'0')}</p>
        <ul>{line.actualSources.map(i=><li key={i.key}><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>openSource(s,i.source))}>Open basis cost {costLabel(i.source)}</button> · {i.source.vendorName} · {signedDollars(i.amountCents)}
          {(i.portions??[i]).map((p,n)=><p key={n}>{dispositions[p.disposition]} · {signedDollars(p.amountCents)} · {p.ruleCode??'No applicable rule'} · {p.reason}</p>)}</li>)}</ul>
        {line.commitments.length>0&&<CommitmentGroups {...{api,ctx,job,cutoff,onFailure}} groups={line.commitments}/>}
        {line.overlaps.map(o=><p key={o.key}>{costLabel(o.source)} · Overlap removed {signedDollars(o.amountCents)} · {o.basis}</p>)}
        {line.adjustments.map(p=><button type="button" className="text-button" key={p.id} disabled={action.locked} onClick={()=>action.run(s=>openAdjustment(s,p))}>Open basis adjustment {p.revision}</button>)}</section>}
      {opened?.proof&&<CostEvidence {...{api,ctx,job}} proof={opened.proof}/>}
      {opened?.policy&&<PolicyFacts edition={opened.policy}/>}
      {opened?.adjustment&&<section aria-label="Cost basis adjustment"><p>Adjustment {opened.adjustment.revision} · {opened.adjustment.adjustmentDate} · {opened.adjustment.reason}</p>
        <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={opened.adjustment.evidence} downloadLabel="Download basis adjustment evidence"/></section>}
      <p>Assessment SHA-256 <code>{a.sha256}</code></p></>}</section>;
}
