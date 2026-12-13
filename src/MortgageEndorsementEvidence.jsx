import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {endorsementEvidenceCommand} from './lib/mortgage-endorsements.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export function EndorsementEvidenceFacts({value,jobId,api,ctx}){
  return <div><p>Signed by {value.signerName}{value.signerCapacity?' · '+value.signerCapacity:''} · Endorsed {value.endorsementDate}</p>
    {value.evidence.kind==='external_reference'&&value.evidence.sha256===null?<p>External evidence {value.evidence.reference}</p>:
      <SignedEvidenceSource link={value.evidence} jobId={jobId} {...{api,ctx}}/>}
    <p>Evidence recorded by {value.actor} · Revision {value.event.revision}</p>
  </div>;
}
export default function MortgageEndorsementEvidence({api,ctx,path,claim,report,reload,item,onFailure}){
  const [draft,setDraft]=useState(null),action=useAmendmentAction({api,ctx,path,onFailure});
  const today=localCalendarDay(),job={id:claim.jobId};
  function submit(e){
    e.preventDefault();
    const make=()=>endorsementEvidenceCommand(report,item,draft,today);
    action.commit(make,(response,command)=>{
      const event=response?.event;
      const {action:kind,expectedRevision,expectedSha256,...facts}=command;
      if(!validMortgageChange(event,claim,report.caseId)||event.revision!==expectedRevision+1||event.previousSha256!==expectedSha256)return false;
      return event.action===kind&&Object.keys(facts).every(k=>canonicalReportJson(event.data[k])===canonicalReportJson(facts[k]));
    },async(_,signal)=>{setDraft(null);await reload(signal);},reload);
  }
  const t=item.lastRetraction;
  const available=report.canManageEndorsements&&['outstanding','endorsed'].includes(item.status);
  return <>
    {item.endorsement&&<EndorsementEvidenceFacts value={item.endorsement} jobId={job.id} {...{api,ctx}}/>}
    {t&&<p>Previous endorsement retracted by {t.actor} · {t.reason} · {t.sourceReference}</p>}
    {action.error&&<p role="alert">{action.error}</p>}
    {available&&!draft&&(item.status==='outstanding'?
      <button type="button" className="button secondary" onClick={()=>setDraft({signerName:item.payeeName,signerCapacity:'',endorsementDate:'',
        evidence:{kind:'external_reference',reference:'',sha256:''}})}>Record endorsement</button>:
      <button type="button" className="text-button" onClick={()=>setDraft({retract:true,reason:'',sourceReference:''})}>Retract endorsement</button>)}
    {available&&draft&&<form onSubmit={submit} className="protected-form"><fieldset disabled={action.locked}>
      <legend>{draft.retract?'Retract the observed endorsement':'Record endorsement evidence'} · {item.payeeName}</legend>
      {draft.retract?<><label>Retraction reason<input required maxLength={500} value={draft.reason} onChange={e=>setDraft({...draft,reason:e.target.value})}/></label>
        <label>Retraction source reference<input required maxLength={200} value={draft.sourceReference} onChange={e=>setDraft({...draft,sourceReference:e.target.value})}/></label></>:
        <><label>Endorsement signer<input required maxLength={200} value={draft.signerName} onChange={e=>setDraft({...draft,signerName:e.target.value})}/></label>
          <label>Signer capacity<input maxLength={200} value={draft.signerCapacity} onChange={e=>setDraft({...draft,signerCapacity:e.target.value})}/></label>
          <label>Endorsement date<input required type="date" min={report.case.heldCheck.checkDate} max={today} value={draft.endorsementDate} onChange={e=>setDraft({...draft,endorsementDate:e.target.value})}/></label>
          <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Endorsement evidence source" requireExternalHash={false}/>
        </>}
    </fieldset>
      <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact endorsement observation':draft.retract?'Save endorsement retraction':'Save endorsement evidence'}</button>
      <button type="button" disabled={action.locked} className="text-button" onClick={()=>setDraft(null)}>Cancel endorsement entry</button>
    </form>}
  </>;
}
