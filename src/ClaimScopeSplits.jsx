import React,{useState} from 'react';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {sourceDifference} from './lib/claim-line-financial-facts.mjs';
import {splitAmounts,validSplitHistory,validSplitReport} from './lib/claim-scope-splits.mjs';
import {useClaimScopeReview} from './useClaimScopeReview.mjs';

const blank=()=>({id:crypto.randomUUID(),contractorKey:'',carrierAmount:'',contractorAmount:''});
const states={active:'Active',stale:'Superseded',withdrawn:'Withdrawn'};
function Capacity({report}){
  return <details><summary>Source capacity</summary><table><caption>Remaining source amounts</caption>
    <thead><tr><th scope="col">Source</th><th scope="col">Line</th><th scope="col">Original</th><th scope="col">Assigned</th><th scope="col">Remaining</th></tr></thead>
    <tbody>{[['Carrier',report.carrierCandidates],['Contractor',report.contractorCandidates]].flatMap(([name,lines])=>lines.map(c=><tr key={name+c.key}>
      <td>{name}</td><th scope="row">{scopeLineLabel(c.line)}</th><td>{signedDollars(c.line.amountCents)}</td><td>{signedDollars(c.usedCents)}</td><td>{signedDollars(c.remainingCents)}</td>
    </tr>))}</tbody></table></details>;
}
function Options({records}){
  return <><option value="">Select a line</option>{records.filter(c=>c.remainingCents!=='0').map(c=>
    <option key={c.key} value={c.key}>{scopeLineLabel(c.line)} · {c.line.description} · {signedDollars(c.remainingCents)} remaining</option>)}</>;
}
export default function ClaimScopeSplits({api,claim,ctx,archived,onFailure,onCommitted,externalRevision}){
  const review=useClaimScopeReview({api,ctx,claimId:claim.id,suffix:'/splits',validReport:validSplitReport,validHistory:validSplitHistory,onFailure,onCommitted,externalRevision});
  const {report,history,busy,error,uncertain}=review;
  const [carrierKey,setCarrier]=useState(''),[basis,setBasis]=useState(''),[rows,setRows]=useState(()=>[blank()]);
  const [withdrawId,setWithdraw]=useState(''),[reason,setReason]=useState('');
  const carrier=report?.carrierCandidates.find(c=>c.key===carrierKey);
  const proposal=splitAmounts(carrier,report?.contractorCandidates??[],rows);
  const write=ctx.grants.includes('claims:write')&&!archived,locked=busy||uncertain;
  function change(id,key,value){setRows(list=>list.map(r=>r.id===id?{...r,[key]:value}:r));}
  function save(action){
    review.save(()=>{
      if(action==='withdraw')return {action,matchId:withdrawId,basis:reason};
      if(!proposal.allocations)throw Error(proposal.error??'Complete each allocation.');
      return {action,basis,carrierKey,carrierSha256:report.carrier.sha256,contractorSha256:report.contractor.sha256,allocations:proposal.allocations};
    },()=>{setCarrier('');setBasis('');setRows([blank()]);setWithdraw('');setReason('');});
  }
  const splits=new Map((report?.splits??[]).map(s=>[s.id,s]));for(const s of history?.items??[])splits.set(s.id,s);
  return <section aria-label="Split scope matches"><h4>Split scope matches</h4>
    <button type="button" className="button secondary" disabled={locked} onClick={review.refresh}>{report?'Refresh split matches':'Review split matches'}</button>
    {busy&&<p role="status">Loading split matches…</p>}{error&&<p role="alert">{error}</p>}
    {report&&<><Capacity report={report}/>
      {write&&report.carrierCandidates.some(c=>c.remainingCents!=='0')&&report.contractorCandidates.some(c=>c.remainingCents!=='0')&&
        <form className="protected-form" onSubmit={e=>{e.preventDefault();save('split');}}><fieldset disabled={locked}><legend>Allocate source portions</legend>
          <label>Split carrier line<select aria-label="Split carrier line" required value={carrierKey} onChange={e=>setCarrier(e.target.value)}><Options records={report.carrierCandidates}/></select></label>
          {rows.map((r,i)=><fieldset key={r.id}><legend>Allocation {i+1}</legend>
            <label>Split contractor line<select aria-label={'Split contractor line '+(i+1)} required value={r.contractorKey} onChange={e=>change(r.id,'contractorKey',e.target.value)}>
              <Options records={report.contractorCandidates}/></select></label>
            <label>Carrier portion (USD)<input aria-label={'Carrier portion '+(i+1)} inputMode="decimal" required value={r.carrierAmount} onChange={e=>change(r.id,'carrierAmount',e.target.value)}/></label>
            <label>Contractor portion (USD)<input aria-label={'Contractor portion '+(i+1)} inputMode="decimal" required value={r.contractorAmount} onChange={e=>change(r.id,'contractorAmount',e.target.value)}/></label>
            {rows.length>1&&<button type="button" aria-label={'Remove allocation '+(i+1)} className="text-button" onClick={()=>setRows(list=>list.filter(a=>a.id!==r.id))}>Remove allocation</button>}
          </fieldset>)}
          <button type="button" className="text-button" disabled={rows.length>=report.contractorCandidates.filter(c=>c.remainingCents!=='0').length}
            onClick={()=>setRows(list=>[...list,blank()])}>Add allocation</button>
          {proposal.error&&<p role="alert">{proposal.error}</p>}{proposal.allocations&&<p>Carrier remainder after split {signedDollars(proposal.remainingCents)}</p>}
          <label>Split basis<input required maxLength={500} value={basis} onChange={e=>setBasis(e.target.value)}/></label>
          <button className="button primary" disabled={!proposal.allocations||!basis.trim()}>Record split match</button>
        </fieldset></form>}
      {!splits.size&&<p>No reviewed split matches to display.</p>}
      {[...splits.values()].map(s=><article key={s.id} aria-label={'Split match '+scopeLineLabel(s.carrier.line)}><h5>{scopeLineLabel(s.carrier.line)}</h5>
        <p><strong>{states[s.status]}</strong> · Reviewed by {s.reviewedBy} · {new Date(s.reviewedAt).toLocaleString()}</p>
        <p>{s.carrierSource.sourceReference} (revision {s.carrierSource.revision}) · {s.contractorSource.sourceReference} (revision {s.contractorSource.revision})</p>
        <table><caption>Recorded allocations</caption><thead><tr><th scope="col">Contractor line</th><th scope="col">Carrier portion</th><th scope="col">Contractor portion</th></tr></thead>
          <tbody>{s.allocations.map(a=><tr key={a.contractor.key}><th scope="row">{scopeLineLabel(a.contractor.line)}</th><td>{signedDollars(a.carrierCents)}</td>
            <td>{signedDollars(a.contractorCents)}</td></tr>)}</tbody></table>
        <p>Contractor less carrier {sourceDifference(s.carrierTotalCents,s.contractorTotalCents)}</p><p>Split basis · {s.basis}</p>
        {s.withdrawal&&<p>Withdrawal reason · {s.withdrawal.basis} · {s.withdrawal.actor} · {new Date(s.withdrawal.createdAt).toLocaleString()}</p>}
        {write&&!s.withdrawal&&withdrawId!==s.id&&<button type="button" className="text-button" disabled={locked} onClick={()=>{setWithdraw(s.id);setReason('');}}>Withdraw split</button>}
        {write&&withdrawId===s.id&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('withdraw');}}><fieldset disabled={locked}>
          <label>Split withdrawal reason<input maxLength={500} required value={reason} onChange={e=>setReason(e.target.value)}/></label>
          <button className="button secondary" disabled={!reason.trim()}>Confirm split withdrawal</button>
          <button type="button" className="text-button" onClick={()=>setWithdraw('')}>Cancel withdrawal</button>
        </fieldset></form>}
      </article>)}
      {(!history||history.nextBeforeRevision)&&<button type="button" className="button secondary" disabled={locked} onClick={review.browse}>{history?'Load earlier split matches':'View split history'}</button>}
      {uncertain&&<button type="button" className="button secondary" disabled={busy} onClick={review.retry}>Retry exact split review</button>}
    </>}
  </section>;
}
