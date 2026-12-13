import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {instrumentCommand} from './lib/check-instrument-status.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {validHeldCheck} from './lib/held-checks.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';

const blankEvidence=()=>({kind:'external_reference',reference:'',sha256:''});
const initial=()=>({action:'record_check_stop',stopDate:'',reason:'',evidence:blankEvidence()});
export function InstrumentAmounts({status}){
  return <p>Available held amount {signedDollars(status.availableCents)} · Disputed {signedDollars(status.disputedCents)} · Superseded {signedDollars(status.supersededCents)}
    {status.returnedHeldCents!==undefined&&<> · Held balance blocked by bank return {signedDollars(status.returnedHeldCents)}</>}</p>;
}
export default function MortgageInstrumentStatus({api,ctx,path,claim,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),s=report.instrumentStatus,job={id:claim.jobId},listPath='/v1/claims/'+encodeURIComponent(claim.id)+'/held-checks';
  const [stopForm,setStopForm]=useState(initial),[link,setLink]=useState({action:'link_replacement_check',replacementId:'',replacementSha256:'',sourceReference:''});
  const [correction,setCorrection]=useState(null),[checks,setChecks]=useState(null);
  const writable=report.canManageInstrument,target=checks?.items.find(c=>c.checkId===link.replacementId);
  async function browse(signal,more=false){
    const cursor=more?checks?.nextCursor:null,r=await api.request(listPath+(cursor?'?afterId='+encodeURIComponent(cursor):''),{signal});
    if(r?.claimId!==claim.id||!Array.isArray(r.items)||!r.items.every(c=>validHeldCheck(c,claim))||r.nextCursor!==null&&r.nextCursor!==r.items.at(-1)?.checkId)throw Error('The replacement check list could not be verified.');
    const rows=more?[...checks.items,...r.items]:r.items;
    if(new Set(rows.map(c=>c.checkId)).size!==rows.length)throw Error('Refresh the check register to review the current replacement list.');
    if(!signal.aborted){setChecks({...r,items:rows});if(!more)setLink({action:'link_replacement_check',replacementId:'',replacementSha256:'',sourceReference:''});}
  }
  function save(e,draft){
    e.preventDefault();action.commit(()=>instrumentCommand(report,draft,target),(r,cmd)=>{
      const ev=r?.event,d=ev?.data;if(!validMortgageChange(ev,claim,report.caseId)||ev.action!==cmd.action||ev.revision!==cmd.expectedRevision+1||ev.previousSha256!==cmd.expectedSha256)return false;
      switch(cmd.action){
        case 'record_check_stop':return d.instrument.sha256===cmd.checkSha256&&d.stopDate===cmd.stopDate&&d.reason===cmd.reason&&canonicalReportJson(d.evidence)===canonicalReportJson(cmd.evidence);
        case 'link_replacement_check':return d.stop.sha256===cmd.stopSha256&&d.instrument.checkId===cmd.replacementCheckId&&d.instrument.sha256===cmd.replacementSha256&&d.sourceReference===cmd.sourceReference;
        case 'void_check_stop':return d.stopSha256===cmd.stopSha256&&d.reason===cmd.reason&&canonicalReportJson(d.evidence)===canonicalReportJson(cmd.evidence);
        default:return d.linkSha256===cmd.linkSha256&&d.reason===cmd.reason&&d.sourceReference===cmd.sourceReference;
      }
    },async(_,signal)=>{setStopForm(initial());setCorrection(null);setChecks(null);await reload(signal);},reload);
  }
  const history=report.case.instrumentHistory;
  return <section aria-label="Check stops and reissues"><h5>Check stops and reissues</h5>
    <p>Instrument status · {{active:'Active',stopped:'Stopped',reissued:'Reissued',returned:'Bank returned'}[s.status]}</p><InstrumentAmounts status={s}/>
    {action.error&&<p role="alert">{action.error}</p>}
    {s.stop&&<><p>Stop dated {s.stop.stopDate} · {s.stop.reason} · {s.stop.evidence.reference??s.stop.evidence.versionId}</p>
      {s.stop.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={s.stop.evidence} downloadLabel="Download check stop evidence"/>}</>}
    {s.replacement&&<p>Replacement {s.replacement.instrument.checkReference} · Face {signedDollars(s.replacement.instrument.faceCents)} · {s.replacement.sourceReference}</p>}
    {history&&<details><summary>Instrument status history</summary>
      {history.stops.map(v=><p key={v.event.id}>Stop {v.stopDate} · {v.reason} · {v.evidence.reference??v.evidence.versionId} · {v.actor} · {v.status}
        {v.voided?' · '+v.voided.reason+' · '+(v.voided.evidence.reference??v.voided.evidence.versionId):''}</p>)}
      {history.replacements.map(v=><p key={v.event.id}>Replacement {v.instrument.checkReference} · {v.sourceReference} · {v.actor} · {v.status}
        {v.voided?' · '+v.voided.reason+' · '+v.voided.sourceReference:''}</p>)}</details>}
    {writable&&!s.stop&&!correction&&<form className="protected-form" onSubmit={e=>save(e,stopForm)}><fieldset disabled={action.locked}><legend>Observed stop on {report.currentCheck.checkReference}</legend>
      <label>Check stop date<input required type="date" min={report.currentCheck.checkDate} max={report.documentChecklist.asOfDate} value={stopForm.stopDate} onChange={e=>setStopForm({...stopForm,stopDate:e.target.value})}/></label>
      <label>Check stop reason<input required maxLength={500} value={stopForm.reason} onChange={e=>setStopForm({...stopForm,reason:e.target.value})}/></label>
      <SignatureEvidenceFields {...{api,ctx,job}} draft={stopForm} setDraft={setStopForm} label="Check stop evidence source" requireExternalHash={false} documentLabel="Check evidence document" versionLabel="Check evidence version"/>
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact check stop':'Record check stop'}</button></form>}
    {writable&&s.stop&&!correction&&<>
      {s.replacement?<button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection({action:'void_replacement_link',linkSha256:s.replacement.event.sha256,reason:'',sourceReference:''})}>Void replacement link</button>:
        <><button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection({action:'void_check_stop',stopSha256:s.stop.event.sha256,reason:'',evidence:blankEvidence()})}>Void check stop</button>
          <button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(signal=>browse(signal))}>{checks?'Refresh replacement checks':'Browse replacement checks'}</button>
          {checks&&<form className="protected-form" onSubmit={e=>save(e,link)}><fieldset disabled={action.locked}><legend>Link a separately registered check on this claim</legend>
            <label>Replacement check<select aria-label="Replacement check" required value={link.replacementId} onChange={e=>{
              const selected=checks.items.find(c=>c.checkId===e.target.value);setLink({...link,replacementId:selected?.checkId??'',replacementSha256:selected?.sha256??''});}}>
              <option value="">Select the replacement instrument</option>{checks.items.filter(c=>c.checkId!==report.caseId).map(c=><option key={c.checkId} value={c.checkId}>
                {c.checkReference} · {c.holder} · {signedDollars(c.faceCents)}</option>)}</select></label>
            {checks.nextCursor&&<button type="button" className="text-button" onClick={()=>action.run(signal=>browse(signal,true))}>Load more replacement checks</button>}
            <label>Replacement link source<input required maxLength={200} value={link.sourceReference} onChange={e=>setLink({...link,sourceReference:e.target.value})}/></label>
          </fieldset><button className="button primary" disabled={action.busy||!target}>{action.uncertain?'Retry exact replacement link':'Link replacement check'}</button></form>}
        </>}
    </>}
    {correction&&<form className="protected-form" onSubmit={e=>save(e,correction)}><fieldset disabled={action.locked}><legend>Correct the instrument record</legend>
      <label>{correction.action==='void_check_stop'?'Stop void reason':'Replacement void reason'}<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
      {correction.action==='void_check_stop'?<SignatureEvidenceFields {...{api,ctx,job}} draft={correction} setDraft={setCorrection} label="Stop correction evidence source" requireExternalHash={false}
        documentLabel="Check evidence document" versionLabel="Check evidence version"/>:<label>Replacement void source<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label>}
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact instrument correction':correction.action==='void_check_stop'?'Save stop void':'Save replacement void'}</button>
      <button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection(null)}>Cancel instrument correction</button></form>}
  </section>;
}
