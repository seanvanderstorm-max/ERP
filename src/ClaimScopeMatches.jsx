import React,{useState} from 'react';
import {useClaimScopeReview} from './useClaimScopeReview.mjs';
import {sourceDifference} from './lib/claim-line-financial-facts.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {validMatchHistory,validScopeMatchReport} from './lib/claim-scope-matches.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

const statusNames={active:'Active',stale:'Superseded',withdrawn:'Withdrawn'};
const sides=[['carrier','Carrier'],['contractor','Contractor']];
export default function ClaimScopeMatches({api,claim,ctx,archived,onFailure,onCommitted,externalRevision}){
  const [carrierKey,setCarrier]=useState(''),[contractorKey,setContractor]=useState(''),[basis,setBasis]=useState('');
  const [withdrawId,setWithdraw]=useState(''),[reason,setReason]=useState('');
  const review=useClaimScopeReview({api,ctx,claimId:claim.id,validReport:validScopeMatchReport,validHistory:validMatchHistory,onFailure,onCommitted,externalRevision});
  const {report,history,busy,error,uncertain,browse,refresh}=review;
  const write=ctx.grants.includes('claims:write')&&!archived;
  function save(action){
    review.save(()=>action==='match'?{action,basis,carrierSha256:report.carrier.sha256,contractorSha256:report.contractor.sha256,carrierKey,contractorKey}:
      {action,basis:reason,matchId:withdrawId},()=>{
        setCarrier('');setContractor('');setBasis('');setWithdraw('');setReason('');
      });
  }
  const matches=new Map((report?.matches??[]).map(m=>[m.id,m]));
  for(const m of history?.items??[])matches.set(m.id,m);
  const carrier=report?.carrierCandidates.find(c=>c.key===carrierKey),contractor=report?.contractorCandidates.find(c=>c.key===contractorKey);
  const sameCode=carrier&&contractor&&carrier.line.code===contractor.line.code;
  return <section aria-label="Reviewed scope code matches"><h4>Reviewed scope code matches</h4>
    <button type="button" className="button secondary" disabled={busy||uncertain} onClick={refresh}>{report?'Refresh scope code matches':'Review scope code matches'}</button>
    {busy&&<p role="status">Loading scope review…</p>}{error&&<p role="alert">{error}</p>}
    {report&&<>
      {write&&report.carrierCandidates.length>0&&report.contractorCandidates.length>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('match');}}>
        <fieldset disabled={busy||uncertain}><legend>Match two source lines</legend>
          {sides.map(([side,title])=><label key={side}>{title} unmatched line<select required value={side==='carrier'?carrierKey:contractorKey}
            onChange={e=>(side==='carrier'?setCarrier:setContractor)(e.target.value)}><option value="">Select a line</option>
            {report[side+'Candidates'].map(c=><option value={c.key} key={c.key}>{scopeLineLabel(c.line)} · {c.line.description} · {signedDollars(c.line.amountCents)}</option>)}
          </select></label>)}
          <label>Match basis<input required maxLength={500} value={basis} onChange={e=>setBasis(e.target.value)}/></label>
          {sameCode&&<p>Choose different source codes for a reviewed code match.</p>}
          <button className="button primary" disabled={!carrier||!contractor||sameCode||!basis.trim()}>Record reviewed code match</button>
        </fieldset></form>}
      {!matches.size&&<p>No reviewed code matches to display.</p>}
      {[...matches.values()].map(m=><article key={m.id} aria-label={'Reviewed match '+scopeLineLabel(m.carrier.line)+' → '+scopeLineLabel(m.contractor.line)}>
        <h5>{scopeLineLabel(m.carrier.line)} → {scopeLineLabel(m.contractor.line)}</h5><p><strong>{statusNames[m.status]}</strong> · Reviewed by {m.reviewedBy} · {new Date(m.reviewedAt).toLocaleString()}</p>
        {sides.map(([side,title])=><p key={side}>{title} {scopeLineLabel(m[side].line)} · {m[side].line.description} · {signedDollars(m[side].line.amountCents)} · {m[side+'Source'].sourceReference} (revision {m[side+'Source'].revision})</p>)}
        <p>Contractor less carrier {sourceDifference(m.carrier.line.amountCents,m.contractor.line.amountCents)}</p><p>Match basis · {m.basis}</p>
        {m.withdrawal&&<p>Withdrawal reason · {m.withdrawal.basis} · {m.withdrawal.actor} · {new Date(m.withdrawal.createdAt).toLocaleString()}</p>}
        {write&&!m.withdrawal&&withdrawId!==m.id&&<button type="button" className="text-button" disabled={busy||uncertain} onClick={()=>{setWithdraw(m.id);setReason('');}}>Withdraw match</button>}
        {write&&withdrawId===m.id&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('withdraw');}}>
          <fieldset disabled={busy||uncertain}><label>Withdrawal reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
            <button className="button secondary" disabled={!reason.trim()}>Confirm withdrawal</button>
            <button type="button" className="text-button" onClick={()=>setWithdraw('')}>Cancel withdrawal</button>
          </fieldset></form>}
      </article>)}
      {(!history||history.nextBeforeRevision)&&<button type="button" className="button secondary" disabled={busy||uncertain} onClick={browse}>
        {history?'Load earlier code matches':'View match history'}</button>}
      {uncertain&&<button type="button" className="button secondary" disabled={busy} onClick={review.retry}>Retry exact scope review</button>}
    </>}
  </section>;
}
