import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {carrierDecisionCommand} from './lib/depreciation-decisions.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const blank=()=>({action:'record_carrier_decision',filingId:'',filingSha256:null,decisionDate:'',carrierReference:'',approved:'',approvedReason:'',denied:'',deniedReason:'',
  evidence:{kind:'external_reference',reference:'',sha256:''}});
export function FilingBalance({row}){
  return <p>Requested {signedDollars(row.requestedCents)} · Approved {signedDollars(row.approvedCents)} · Denied {signedDollars(row.deniedCents)} · Outstanding {signedDollars(row.outstandingCents)}</p>;
}
export function CarrierDecisionFacts({row:d}){
  return <><p>{d.decisionDate} · {d.carrierReference} · Packet version {d.packetVersion} · {d.status==='recorded'?'Recorded':'Voided'}</p>
    {d.approvedCents!=='0'&&<p style={{whiteSpace:'pre-wrap'}}>Approved {signedDollars(d.approvedCents)} · {d.approvedReason}</p>}
    {d.deniedCents!=='0'&&<p style={{whiteSpace:'pre-wrap'}}>Denied {signedDollars(d.deniedCents)} · {d.deniedReason}</p>}
    <p>Decision evidence · {d.evidence.reference??d.evidence.versionId}</p>{d.voided&&<p>Voided · {d.voided.reason} · {d.voided.sourceReference} · {d.voided.actor}</p>}</>;
}
export default function DepreciationDecisions({api,ctx,claim,path,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),state=report.carrierDecisions,filings=report.filings.items;
  const [draft,setDraft]=useState(blank),[correction,setCorrection]=useState(null),job={id:claim.jobId};
  const set=(k,v)=>setDraft(d=>({...d,[k]:v})),chosen=filings.find(f=>f.filingId===draft.filingId),balance=state.byFiling.find(b=>b.filingId===draft.filingId);
  async function refresh(signal){setDraft(blank());setCorrection(null);await reload(signal);}
  function save(e,form){
    e.preventDefault();action.commit(()=>carrierDecisionCommand(report,form,submissionCalendarDate(Date.now(),'America/Chicago')),(response,cmd)=>{
      const v=response?.event;if(!validDepreciationEvent(v,claim)||v.fileId!==report.file.fileId||v.action!==cmd.action||v.revision!==cmd.expectedRevision+1||v.previousSha256!==cmd.expectedSha256)return false;
      return (cmd.action!=='record_carrier_decision'||v.data.filing.sha256===cmd.filingSha256)&&Object.keys(cmd).filter(k=>!['action','expectedRevision','expectedSha256','filingSha256'].includes(k))
        .every(k=>canonicalReportJson(cmd[k])===canonicalReportJson(v.data[k]));
    },async(_,signal)=>refresh(signal),refresh);
  }
  return <section aria-label="Carrier depreciation decisions"><h4>Carrier depreciation decisions</h4>
    {state.current&&<section aria-label="Current filing decision balance"><h5>Current filing · {report.filings.current.carrierReference}</h5><FilingBalance row={state.current}/></section>}
    {state.byFiling.filter(b=>b.filingId!==state.current?.filingId).map(b=><details key={b.filingId}><summary>Earlier filed version {b.packetVersion} · {filings.find(f=>f.filingId===b.filingId).carrierReference}</summary><FilingBalance row={b}/></details>)}
    {action.error&&<p role="alert">{action.error}</p>}
    {report.canManageDecisions&&!correction&&state.byFiling.some(v=>v.outstandingCents!=='0')&&<form className="protected-form" onSubmit={e=>save(e,draft)}><fieldset disabled={action.locked}><legend>Actual carrier decision</legend>
      <label>Filing for carrier decision<select required aria-label="Filing for carrier decision" value={draft.filingId} onChange={e=>{
        const f=filings.find(v=>v.filingId===e.target.value);setDraft({...draft,filingId:e.target.value,filingSha256:f?.event.sha256??null});}}>
        <option value="">Select filing receipt</option>{state.byFiling.filter(b=>b.outstandingCents!=='0').map(b=><option key={b.filingId} value={b.filingId}>{filings.find(f=>f.filingId===b.filingId).carrierReference} · Version {b.packetVersion} · {signedDollars(b.outstandingCents)} outstanding</option>)}</select></label>
      {balance&&<p>Available for decision {signedDollars(balance.outstandingCents)}</p>}
      <label>Carrier decision date<input required type="date" min={chosen?.filedDate} max={submissionCalendarDate(Date.now(),'America/Chicago')} value={draft.decisionDate} onChange={e=>set('decisionDate',e.target.value)}/></label>
      <label>Carrier decision reference<input required maxLength={200} value={draft.carrierReference} onChange={e=>set('carrierReference',e.target.value)}/></label>
      <label>Approved amount<input inputMode="decimal" value={draft.approved} onChange={e=>set('approved',e.target.value)}/></label>
      <label>Approval reason<textarea maxLength={1000} value={draft.approvedReason} onChange={e=>set('approvedReason',e.target.value)}/></label>
      <label>Denied amount<input inputMode="decimal" value={draft.denied} onChange={e=>set('denied',e.target.value)}/></label>
      <label>Denial reason<textarea maxLength={1000} value={draft.deniedReason} onChange={e=>set('deniedReason',e.target.value)}/></label>
      <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Carrier decision evidence source" requireExternalHash={false} documentLabel="Carrier decision document" versionLabel="Carrier decision document version"/>
    </fieldset><button className="button primary" disabled={action.busy||!chosen}>{action.uncertain?'Retry exact carrier decision':'Record carrier decision'}</button></form>}
    {state.items.map(row=><article key={row.decisionId} aria-label={'Carrier decision '+row.carrierReference}><h5>{row.carrierReference}</h5><CarrierDecisionFacts row={row}/>
      {row.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={row.evidence} downloadLabel="Download carrier decision evidence"/>}
      {report.voidableDecisionIds&&row.status==='recorded'&&!report.voidableDecisionIds.includes(row.decisionId)&&<p>A recorded receipt match references this decision.</p>}
      {report.canManageDecisions&&row.status==='recorded'&&!correction&&(!report.voidableDecisionIds||report.voidableDecisionIds.includes(row.decisionId))&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>setCorrection({action:'void_carrier_decision',decisionId:row.decisionId,decisionSha256:row.event.sha256,reason:'',sourceReference:''})}>Void carrier decision</button>}
      {correction?.decisionId===row.decisionId&&<form className="protected-form" onSubmit={e=>save(e,correction)}><fieldset disabled={action.locked}><legend>Correct decision</legend>
        <label>Decision void reason<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
        <label>Decision void source<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact correction':'Confirm decision void'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setCorrection(null)}>Cancel decision correction</button></form>}
    </article>)}
  </section>;
}
