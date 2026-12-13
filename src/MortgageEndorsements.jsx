import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useState} from 'react';
import {endorsementCommand} from './lib/mortgage-endorsements.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import MortgageEndorsementEvidence from './MortgageEndorsementEvidence.jsx';

const initial=()=>({payeeName:'',payeeReference:'',instructionSource:'',instructionDate:''});
const label=item=>item.payeeName+(item.payeeReference?' · '+item.payeeReference:'');
export default function MortgageEndorsements({api,ctx,path,claim,report,reload,onFailure}){
  const [draft,setDraft]=useState(initial),[withdraw,setWithdraw]=useState(null);
  const action=useAmendmentAction({api,ctx,path,onFailure});
  const state=report.endorsements,today=localCalendarDay();
  function submit(e,form){
    e.preventDefault();
    const isWithdrawal=Boolean(form.payeeId);
    action.commit(()=>endorsementCommand(report,form,today),(r,command)=>{
      const event=r?.event;
      if(!validMortgageChange(event,claim,report.caseId)||event.revision!==command.expectedRevision+1||event.previousSha256!==command.expectedSha256)return false;
      return isWithdrawal?event.action==='withdraw_endorsement_requirement'&&event.data.payeeId===command.payeeId&&event.data.reason===command.reason:
        event.action==='require_endorsement'&&event.data.payeeName===command.payeeName&&event.data.instructionSource===command.instructionSource;
    },async(_,signal)=>{setDraft(initial());setWithdraw(null);await reload(signal);},reload);
  }
  return <section aria-label="Required endorsements"><h5>Required endorsements</h5>
    <p>{state.outstandingCount} outstanding {state.outstandingCount===1?'endorsement':'endorsements'}</p>
    {action.error&&<p role="alert">{action.error}</p>}
    {state.items.map(item=><article key={item.payeeId} aria-label={'Required endorsement '+label(item)}><h6>{label(item)}</h6>
      <p>{item.status==='withdrawn'?'Withdrawn':item.status==='endorsed'?'Endorsed':'Outstanding'} · Lender instruction {item.instructionSource}
        {item.instructionDate?' · '+item.instructionDate:' · Instruction date not stated'}</p>
      <p>Recorded by {item.requiredBy} · Requirement revision {item.requirement.revision}</p>
      <MortgageEndorsementEvidence {...{api,ctx,path,claim,report,reload,item,onFailure}}/>
      {item.withdrawal&&<p>Withdrawn by {item.withdrawal.actor} · {item.withdrawal.reason} · {item.withdrawal.sourceReference}
        {item.withdrawal.instructionDate?' · '+item.withdrawal.instructionDate:''}</p>}
      {report.canManageEndorsements&&item.status==='outstanding'&&!withdraw&&
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>setWithdraw({payeeId:item.payeeId,reason:'',sourceReference:'',instructionDate:''})}>Withdraw requirement</button>}
      {withdraw?.payeeId===item.payeeId&&<form className="protected-form" onSubmit={e=>submit(e,withdraw)}><fieldset disabled={action.locked}>
        <legend>Withdraw requirement for {label(item)}</legend>
        <label>Withdrawal reason<input required maxLength={500} value={withdraw.reason} onChange={e=>setWithdraw({...withdraw,reason:e.target.value})}/></label>
        <label>Withdrawal source reference<input required maxLength={200} value={withdraw.sourceReference} onChange={e=>setWithdraw({...withdraw,sourceReference:e.target.value})}/></label>
        <label>Withdrawal instruction date<input type="date" max={today} value={withdraw.instructionDate} onChange={e=>setWithdraw({...withdraw,instructionDate:e.target.value})}/></label>
      </fieldset>
      <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact withdrawal':'Save requirement withdrawal'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setWithdraw(null)}>Cancel withdrawal</button></form>}
    </article>)}
    {report.canManageEndorsements&&!withdraw&&<form className="protected-form" onSubmit={e=>submit(e,draft)}>
      <fieldset disabled={action.locked}><legend>Add a named payee</legend>
        <label>Named payee<input required maxLength={200} value={draft.payeeName} onChange={e=>setDraft({...draft,payeeName:e.target.value})}/></label>
        <label>Payee reference<input maxLength={100} value={draft.payeeReference} onChange={e=>setDraft({...draft,payeeReference:e.target.value})}/></label>
        <label>Lender instruction source<input required maxLength={200} value={draft.instructionSource} onChange={e=>setDraft({...draft,instructionSource:e.target.value})}/></label>
        <label>Lender instruction date<input type="date" max={today} value={draft.instructionDate} onChange={e=>setDraft({...draft,instructionDate:e.target.value})}/></label>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact endorsement requirement':'Add required endorsement'}</button>
    </form>}
  </section>;
}
