import React,{useState} from 'react';
import {deadlineCommand,deadlineNames} from './lib/depreciation-deadline.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

function blank(action='record_deadline',current=null){
  return {action,deadlineSha256:current?.event.sha256??null,deadlineDate:'',noticeDate:'',issuerName:'',sourceReference:'',reason:''};
}
export function DeadlineSummary({state}){
  const current=state?.current;
  return <><p>{current?'Filing deadline '+current.deadlineDate:'Filing deadline unknown'}</p>
    {current&&<p>Notice {current.noticeDate} · {current.issuerName} · {current.sourceReference}</p>}
    {state?.history.length>0&&<details><summary>Filing deadline history</summary><ol>{state.history.map(e=><li key={e.event.id}>
      {deadlineNames[e.action]} · {e.deadlineDate??'Unknown'} · Notice {e.noticeDate} · {e.issuerName} · {e.sourceReference} · {e.actor}{e.reason?' · '+e.reason:''}
    </li>)}</ol></details>}</>;
}
export default function DepreciationDeadline({api,ctx,claim,path,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),state=report.filingDeadline,current=state.current;
  const [draft,setDraft]=useState(()=>blank()),[editing,setEditing]=useState(false);
  const put=(field,value)=>setDraft(prev=>({...prev,[field]:value})),today=submissionCalendarDate(Date.now(),'America/Chicago');
  function begin(type){setDraft(blank(type,current));setEditing(true);}
  async function refresh(signal){setEditing(false);setDraft(blank());await reload(signal);}
  function save(e){
    e.preventDefault();action.commit(()=>deadlineCommand(report,draft,today),(r,cmd)=>{
      const ev=r?.event;return validDepreciationEvent(ev,claim)&&ev.fileId===report.file.fileId&&ev.action===cmd.action&&ev.revision===cmd.expectedRevision+1&&ev.previousSha256===cmd.expectedSha256&&
        ev.data.deadlineDate===(cmd.deadlineDate??null)&&ev.data.noticeDate===cmd.noticeDate&&ev.data.issuerName===cmd.issuerName&&ev.data.sourceReference===cmd.sourceReference&&
        ev.data.reason===(cmd.reason??null)&&(ev.data.previous?.sha256??null)===(cmd.deadlineSha256??null);
    },async(_,signal)=>refresh(signal),refresh);
  }
  return <section aria-label="Carrier filing deadline"><h4>Carrier filing deadline</h4><DeadlineSummary state={state}/>
    {action.error&&<p role="alert">{action.error}</p>}
    {report.canManageDeadline&&current&&!editing&&<>
      <button type="button" className="text-button" onClick={()=>begin('replace_deadline')}>Replace carrier deadline</button>
      <button type="button" className="text-button" onClick={()=>begin('withdraw_deadline')}>Withdraw carrier deadline</button></>}
    {report.canManageDeadline&&(!current||editing)&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Carrier notice</legend>
      {draft.action!=='withdraw_deadline'&&<label>Carrier deadline date<input required type="date" value={draft.deadlineDate} onChange={e=>put('deadlineDate',e.target.value)}/></label>}
      <label>Carrier notice date<input required type="date" max={today} value={draft.noticeDate} onChange={e=>put('noticeDate',e.target.value)}/></label>
      <label>Carrier issuer or desk<input required maxLength={200} value={draft.issuerName} onChange={e=>put('issuerName',e.target.value)}/></label>
      <label>Deadline source reference<input required maxLength={200} value={draft.sourceReference} onChange={e=>put('sourceReference',e.target.value)}/></label>
      {draft.action!=='record_deadline'&&<label>Deadline change reason<input required maxLength={500} value={draft.reason} onChange={e=>put('reason',e.target.value)}/></label>}
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact deadline entry':
      draft.action==='record_deadline'?'Record carrier deadline':draft.action==='replace_deadline'?'Save revised deadline':'Confirm deadline withdrawal'}</button>
      {editing&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>{setEditing(false);setDraft(blank());}}>Cancel deadline change</button>}</form>}
  </section>;
}
