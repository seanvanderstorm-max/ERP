import React,{useState} from 'react';
import {custodyCommand} from './lib/mortgage-custody.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const blank=current=>({releasedBy:current??'',receivedBy:'',localTime:'',offset:'',sourceReference:''});
export function CustodySummary({custody}){
  return <p>Current custodian · {custody.currentCustodian??'No handoff observed'}</p>;
}
export default function MortgageCustody({api,ctx,path,claim,report,reload,onFailure}){
  const custody=report.custody;
  const [form,setForm]=useState(()=>blank(custody.currentCustodian)),[correction,setCorrection]=useState(null);
  const action=useAmendmentAction({api,ctx,path,onFailure});
  function save(e,draft){
    e.preventDefault();
    action.commit(()=>custodyCommand(report,draft),(r,cmd)=>{
      const event=r?.event;if(!validMortgageChange(event,claim,report.caseId)||event.action!==cmd.action||event.revision!==cmd.expectedRevision+1||event.previousSha256!==cmd.expectedSha256)return false;
      const keys=cmd.action==='transfer_custody'?['transferredAt','releasedBy','receivedBy','sourceReference']:['handoffId','handoffSha256','reason','sourceReference'];
      return keys.every(k=>event.data[k]===cmd[k]);
    },async(r,signal)=>{
      const current=r.event.action==='transfer_custody'?r.event.data.receivedBy:
        custody.items.filter(h=>h.status==='recorded'&&h.handoffId!==r.event.data.handoffId).at(-1)?.receivedBy;
      setForm(blank(current));setCorrection(null);await reload(signal);
    },reload);
  }
  return <section aria-label="Physical check custody"><h5>Physical check custody</h5><CustodySummary custody={custody}/>
    {action.error&&<p role="alert">{action.error}</p>}
    {custody.items.map(r=><article key={r.handoffId} aria-label={'Custody handoff '+r.sourceReference}><h6>{r.sourceReference}</h6>
      <p>{r.status==='voided'?'Voided':'Recorded'} · Released by {r.releasedBy} · Received by {r.receivedBy}</p>
      <p>Observed {r.transferredAt} · UTC {r.transferredAtUtc} · Recorded by {r.actor}</p>
      {r.voided&&<p>Voided by {r.voided.actor} · {r.voided.reason} · {r.voided.sourceReference}</p>}
      {!correction&&report.canManageCustody&&r.handoffId===custody.latestHandoff?.id&&
        <button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection({handoffId:r.handoffId,reason:'',sourceReference:''})}>Void custody handoff</button>}
      {correction?.handoffId===r.handoffId&&<form onSubmit={e=>save(e,correction)} className="protected-form"><fieldset disabled={action.locked}>
        <legend>Void the latest physical handoff</legend>
        <label>Custody void reason<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
        <label>Custody void source reference<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact custody correction':'Save custody void'}</button>
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>setCorrection(null)}>Cancel custody correction</button></form>}
    </article>)}
    {report.canManageCustody&&!correction&&<form className="protected-form" onSubmit={e=>save(e,form)}><fieldset disabled={action.locked}>
      <legend>Observed handoff of {report.case.heldCheck.checkReference}</legend>
      <label>Released by<input required maxLength={200} value={form.releasedBy} onChange={e=>setForm({...form,releasedBy:e.target.value})}/></label>
      <label>Received by<input required maxLength={200} value={form.receivedBy} onChange={e=>setForm({...form,receivedBy:e.target.value})}/></label>
      <label>Custody handoff time<input required type="datetime-local" step="1" value={form.localTime} onChange={e=>setForm({...form,localTime:e.target.value})}/></label>
      <label>Handoff UTC offset<input required list={'custody-offsets-'+report.caseId} placeholder="−06:00, −05:00 or Z" maxLength={6}
        value={form.offset} onChange={e=>setForm({...form,offset:e.target.value.replace('−','-')})}/></label>
      <datalist id={'custody-offsets-'+report.caseId}><option value="-06:00">Central Standard Time</option><option value="-05:00">Central Daylight Time</option><option value="Z">UTC</option></datalist>
      <label>Custody source reference<input required maxLength={200} value={form.sourceReference} onChange={e=>setForm({...form,sourceReference:e.target.value})}/></label>
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact custody handoff':'Record custody handoff'}</button></form>}
  </section>;
}
