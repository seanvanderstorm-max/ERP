import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {inspectionOutcomeNames,outcomeCommand} from './lib/mortgage-inspection-outcomes.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const blank=()=>({outcome:'',outcomeDate:'',reportedBy:'',findings:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
function OutcomeFacts({entry,api,ctx,jobId}){
  return <div><p>{inspectionOutcomeNames[entry.outcome]} · {entry.outcomeDate} · Reported by {entry.reportedBy} · {entry.status==='recorded'?'Recorded':'Retracted'}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{entry.findings}</p>
    {entry.evidence.kind==='external_reference'&&!entry.evidence.sha256?<p>External evidence {entry.evidence.reference}</p>:
      <SignedEvidenceSource {...{api,ctx,jobId}} link={entry.evidence} downloadLabel="Download inspection evidence version"/>}
    {entry.retraction&&<p>Retracted by {entry.retraction.actor} · {entry.retraction.reason} · {entry.retraction.sourceReference}</p>}
  </div>;
}
export default function MortgageInspectionOutcomes({api,ctx,path,claim,report,inspection,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure});
  const [selected,setSelected]=useState(inspection.appointment.sha256),[form,setForm]=useState(blank),[correction,setCorrection]=useState(null);
  const slot=inspection.appointments.find(s=>s.event.sha256===selected),job={id:claim.jobId};
  function changeSlot(value){setSelected(value);setForm(blank());setCorrection(null);}
  function submit(e,draft){
    e.preventDefault();action.commit(()=>outcomeCommand(report,inspection,slot,draft),(r,cmd)=>{
      const ev=r?.event,d=ev?.data;
      if(!validMortgageChange(ev,claim,report.caseId)||ev.action!==cmd.action||ev.previousSha256!==cmd.expectedSha256||ev.revision!==cmd.expectedRevision+1||
        d.inspectionId!==cmd.inspectionId||d.appointment.sha256!==cmd.appointmentSha256)return false;
      const keys=cmd.action==='retract_inspection_outcome'?['outcomeSha256','reason','sourceReference']:['outcome','outcomeDate','reportedBy','findings','evidence'];
      return keys.every(k=>canonicalReportJson(d[k])===canonicalReportJson(cmd[k]));
    },async(_,signal)=>{setForm(blank());setCorrection(null);await reload(signal);},reload);
  }
  return <section aria-label="Inspection outcome evidence"><h6>Inspection outcome evidence</h6>
    <label>Outcome appointment revision<select aria-label="Outcome appointment revision" value={selected} disabled={action.locked} onChange={e=>changeSlot(e.target.value)}>
      {[...inspection.appointments].reverse().map(s=><option key={s.event.id} value={s.event.sha256}>Revision {s.event.revision} · {s.scheduledAt??s.scheduledDate}
        {s.event.sha256===inspection.appointment.sha256?' · Current':' · Superseded'}</option>)}</select></label>
    {action.error&&<p role="alert">{action.error}</p>}
    {slot&&<><p>{selected===inspection.appointment.sha256?'Current appointment':'Superseded appointment'} · {slot.inspectorName} · {slot.sourceReference}</p>
      {slot.activeOutcome?<OutcomeFacts entry={slot.activeOutcome} {...{api,ctx}} jobId={job.id}/>:<p>No active outcome recorded for this appointment revision.</p>}
      {slot.outcomeHistory?.some(s=>s.status==='retracted')&&<details><summary>Retracted inspection outcomes</summary>
        {slot.outcomeHistory.filter(s=>s.status==='retracted').map(s=><OutcomeFacts key={s.outcomeId} entry={s} {...{api,ctx}} jobId={job.id}/>)}</details>}
      {report.canManageInspections&&slot.activeOutcome&&!correction&&<button type="button" disabled={action.locked} className="text-button"
        onClick={()=>setCorrection({retract:true,outcomeSha256:slot.activeOutcome.event.sha256,reason:'',sourceReference:''})}>Retract inspection outcome</button>}
      {report.canManageInspections&&slot.activeOutcome&&correction&&<form className="protected-form" onSubmit={e=>submit(e,correction)}><fieldset disabled={action.locked}>
        <legend>Correction to observed inspection outcome</legend>
        <label>Outcome retraction reason<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
        <label>Outcome retraction source<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact outcome retraction':'Save inspection outcome retraction'}</button>
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>setCorrection(null)}>Cancel outcome retraction</button></form>}
      {report.canManageInspections&&!slot.activeOutcome&&<form className="protected-form" onSubmit={e=>submit(e,form)}><fieldset disabled={action.locked}>
        <legend>Outcome for appointment revision {slot.event.revision}</legend>
        <label>Inspection outcome<select required aria-label="Inspection outcome" value={form.outcome} onChange={e=>setForm({...form,outcome:e.target.value})}>
          <option value="">Select an observed outcome</option>{Object.entries(inspectionOutcomeNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>Inspection outcome date<input required type="date" max={report.documentChecklist.asOfDate} value={form.outcomeDate} onChange={e=>setForm({...form,outcomeDate:e.target.value})}/></label>
        <label>Inspection outcome reported by<input required maxLength={200} value={form.reportedBy} onChange={e=>setForm({...form,reportedBy:e.target.value})}/></label>
        <label>Inspection findings<textarea required rows={3} maxLength={1000} value={form.findings} onChange={e=>setForm({...form,findings:e.target.value})}/></label>
        <SignatureEvidenceFields {...{api,ctx,job}} draft={form} setDraft={setForm} label="Inspection evidence source" requireExternalHash={false}
          documentLabel="Inspection job document" versionLabel="Inspection document version"/>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact inspection outcome':'Save inspection outcome'}</button></form>}
    </>}
  </section>;
}
