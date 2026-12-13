import React,{useState} from 'react';
import {inspectionCommand} from './lib/mortgage-inspections.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import MortgageInspectionOutcomes from './MortgageInspectionOutcomes.jsx';
import {inspectionStatusNames} from './lib/mortgage-inspection-outcomes.mjs';

const blank=draw=>({termsSha256:draw.terms.sha256,inspectionReference:'',scheduledDate:'',localTime:'',offset:'',inspectorName:'',location:'',sourceReference:''});
export function InspectionSlot({slot}){
  return <p>{slot.scheduledAt??slot.scheduledDate}{slot.scheduledAtUtc?' · UTC '+slot.scheduledAtUtc:' · Time not stated'} · {slot.inspectorName}
    {slot.location?' · '+slot.location:''} · {slot.sourceReference}</p>;
}
function AppointmentFields({form,setForm,locked}){
  const rev=Boolean(form.inspectionId),set=(k,v)=>setForm(f=>({...f,[k]:v}));
  return <fieldset disabled={locked}><legend>{rev?'Revised lender inspection':'Schedule a lender inspection'}</legend>
    {!rev&&<label>Inspection reference<input required maxLength={100} value={form.inspectionReference} onChange={e=>set('inspectionReference',e.target.value)}/></label>}
    <label>{rev?'Revised inspection date':'Inspection date'}<input type="date" required value={form.scheduledDate} onChange={e=>set('scheduledDate',e.target.value)}/></label>
    <label>{rev?'Revised inspection local time':'Inspection local time'}<input type="time" step="1" value={form.localTime} onChange={e=>set('localTime',e.target.value)}/></label>
    <label>{rev?'Revised inspection UTC offset':'Inspection UTC offset'}<input maxLength={6} placeholder="-06:00, -05:00 or Z" value={form.offset} onChange={e=>set('offset',e.target.value.replace('−','-'))}/></label>
    <label>{rev?'Revised inspector or desk':'Inspector or desk'}<input required maxLength={200} value={form.inspectorName} onChange={e=>set('inspectorName',e.target.value)}/></label>
    <label>{rev?'Revised inspection location':'Inspection location'}<input maxLength={200} value={form.location} onChange={e=>set('location',e.target.value)}/></label>
    <label>{rev?'Revised inspection source':'Inspection source reference'}<input required maxLength={200} value={form.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
    {rev&&<label>Reschedule reason<input required maxLength={500} value={form.reason} onChange={e=>set('reason',e.target.value)}/></label>}
  </fieldset>;
}
export default function MortgageInspections({api,ctx,path,claim,report,draw,reload,onFailure,focusInspectionId}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),[draft,setDraft]=useState(()=>blank(draw)),[edit,setEdit]=useState(null);
  const items=report.inspections.items.filter(i=>i.drawId===draw.drawId&&(!focusInspectionId||i.inspectionId===focusInspectionId));
  function revise(i){
    const time=i.scheduledAt?.match(/T([^Z+\-]+)(Z|[+-]\d\d:\d\d)$/);
    setEdit({termsSha256:draw.terms.sha256,inspectionId:i.inspectionId,appointmentSha256:i.appointment.sha256,scheduledDate:i.scheduledDate,
      localTime:time?.[1]??'',offset:time?.[2]??'',inspectorName:i.inspectorName,location:i.location??'',sourceReference:'',reason:''});
  }
  function submit(e,form){
    e.preventDefault();action.commit(()=>inspectionCommand(report,draw,form),(r,cmd)=>{
      const ev=r?.event,d=ev?.data;
      return validMortgageChange(ev,claim,report.caseId)&&ev.action===cmd.action&&ev.previousSha256===cmd.expectedSha256&&ev.revision===cmd.expectedRevision+1&&
        d.drawId===draw.drawId&&d.terms.sha256===cmd.termsSha256&&['scheduledDate','scheduledAt','location','inspectorName','sourceReference'].every(k=>d[k]===cmd[k])&&
        (cmd.action==='schedule_inspection'?d.inspectionReference===cmd.inspectionReference:d.inspectionId===cmd.inspectionId&&d.previousAppointment.sha256===cmd.appointmentSha256&&d.reason===cmd.reason);
    },async(_,signal)=>{setDraft(blank(draw));setEdit(null);await reload(signal);},reload);
  }
  return <section aria-label={'Inspection appointments for '+draw.drawReference}><h6>Inspection appointments</h6>
    {action.error&&<p role="alert">{action.error}</p>}{!items.length&&<p>No inspections have been scheduled for this draw.</p>}
    {items.map(i=><article key={i.inspectionId} aria-label={'Lender inspection '+i.inspectionReference}><h6>{i.inspectionReference}</h6>
      <p>{inspectionStatusNames[i.status]} · {i.drawReference}</p><InspectionSlot slot={i}/>
      <details><summary>Inspection appointment history</summary>{i.appointments.map(s=><div key={s.event.id}><InspectionSlot slot={s}/>
        <p>Appointment revision {s.event.revision} · Draw terms revision {s.terms.revision} · {s.actor}{s.reason?' · '+s.reason:''}</p>
        <p>Terms SHA-256 <code>{s.terms.sha256}</code></p></div>)}</details>
      <MortgageInspectionOutcomes key={i.appointment.id} inspection={i} {...{api,ctx,path,claim,report,reload,onFailure}}/>
      {report.canManageInspections&&!edit&&['scheduled','not_performed'].includes(i.status)&&<button type="button" disabled={action.locked} className="text-button" onClick={()=>revise(i)}>Reschedule inspection</button>}
      {edit?.inspectionId===i.inspectionId&&<form className="protected-form" onSubmit={e=>submit(e,edit)}><AppointmentFields form={edit} setForm={setEdit} locked={action.locked}/>
        <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact reschedule':'Save rescheduled inspection'}</button>
        <button type="button" disabled={action.locked} className="text-button" onClick={()=>setEdit(null)}>Cancel reschedule</button></form>}
    </article>)}
    {report.canManageInspections&&!edit&&!focusInspectionId&&<form className="protected-form" onSubmit={e=>submit(e,draft)}><AppointmentFields form={draft} setForm={setDraft} locked={action.locked}/>
      <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact appointment':'Schedule lender inspection'}</button></form>}
  </section>;
}
