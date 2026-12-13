import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {replyCommand} from './lib/depreciation-replies.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export function ReplyHistory({row,api,ctx,jobId}){
  if(!row.replies?.length)return null;
  return <><h6>Replies to {row.itemName}</h6>{row.replies.map(r=><div key={r.replyId}><p>{r.replyDate} · {r.deliveryReference} · {r.recipientName??'Recipient not stated'} · {r.status}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{r.replyText}</p><p>Corrected evidence · {r.evidence.reference??r.evidence.versionId}</p>
    {api&&r.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx,jobId}} link={r.evidence} downloadLabel="Download corrected evidence"/>}
    {r.voided&&<p>Reply voided · {r.voided.reason} · {r.voided.sourceReference}</p>}</div>)}
    {row.resolution&&<><p>Carrier confirmation · {row.resolution.confirmationDate} · {row.resolution.reason} · {row.resolution.evidence.reference??row.resolution.evidence.versionId}</p>
      {api&&row.resolution.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx,jobId}} link={row.resolution.evidence} downloadLabel="Download carrier confirmation"/>}</>}</>;
}
export default function DepreciationReplies({api,ctx,claim,path,report,row,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),[form,setForm]=useState(null),today=submissionCalendarDate(Date.now(),'America/Chicago');
  const set=(k,v)=>setForm(f=>({...f,[k]:v})),allowed=report.canManageDeficiencies&&['open','awaiting_carrier'].includes(row.status);
  function open(type){setForm({action:type,deficiencySha256:row.event.sha256,replySha256:row.activeReply?.event.sha256??null,replyDate:'',replyText:'',recipientName:'',deliveryReference:'',
    confirmationDate:'',reason:'',sourceReference:'',evidence:{kind:'external_reference',reference:'',sha256:''}});}
  async function refresh(signal){setForm(null);await reload(signal);}
  function save(e){
    e.preventDefault();action.commit(()=>replyCommand(report,row,form,today),(r,cmd)=>{
      const v=r?.event;if(!validDepreciationEvent(v,claim)||v.action!==cmd.action||v.fileId!==report.file.fileId||v.revision!==cmd.expectedRevision+1||v.previousSha256!==cmd.expectedSha256)return false;
      if(cmd.action==='record_deficiency_reply'&&(v.data.deficiency.sha256!==cmd.deficiencySha256||v.data.filing.sha256!==cmd.filingSha256))return false;
      if(cmd.action==='resolve_deficiency'&&v.data.reply.sha256!==cmd.replySha256)return false;
      const skip=['action','expectedRevision','expectedSha256','deficiencySha256','filingSha256',...(cmd.action==='resolve_deficiency'?['replySha256']:[])];
      return Object.keys(cmd).filter(k=>!skip.includes(k)).every(k=>canonicalReportJson(cmd[k])===canonicalReportJson(v.data[k]));
    },async(_,signal)=>refresh(signal),refresh);
  }
  return <><ReplyHistory {...{row,api,ctx}} jobId={claim.jobId}/>{action.error&&<p role="alert">{action.error}</p>}
    {allowed&&!form&&<><button type="button" className="text-button" disabled={action.locked} onClick={()=>open('record_deficiency_reply')}>Record deficiency reply</button>
      {row.activeReply&&<><button type="button" className="text-button" disabled={action.locked} onClick={()=>open('resolve_deficiency')}>Record carrier confirmation</button>
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>open('void_deficiency_reply')}>Void deficiency reply</button></>}</>}
    {allowed&&form&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>{row.itemName}</legend>
      {form.action==='record_deficiency_reply'?<>
        <label>Deficiency reply date<input required type="date" min={row.activeReply?.replyDate??row.noticeDate} max={today} value={form.replyDate} onChange={e=>set('replyDate',e.target.value)}/></label>
        <label>Deficiency reply wording<textarea required maxLength={2000} value={form.replyText} onChange={e=>set('replyText',e.target.value)}/></label>
        <label>Reply recipient<input maxLength={200} value={form.recipientName} onChange={e=>set('recipientName',e.target.value)}/></label>
        <label>Reply delivery reference<input required maxLength={200} value={form.deliveryReference} onChange={e=>set('deliveryReference',e.target.value)}/></label>
        <SignatureEvidenceFields {...{api,ctx}} job={{id:claim.jobId}} draft={form} setDraft={setForm} label="Corrected evidence source" requireExternalHash={false}
          documentLabel="Corrected evidence document" versionLabel="Corrected evidence version"/></>:form.action==='resolve_deficiency'?<>
        <label>Carrier confirmation date<input type="date" required min={row.activeReply.replyDate} max={today} value={form.confirmationDate} onChange={e=>set('confirmationDate',e.target.value)}/></label>
        <label>Confirmation reason<input required maxLength={500} value={form.reason} onChange={e=>set('reason',e.target.value)}/></label>
        <SignatureEvidenceFields {...{api,ctx}} job={{id:claim.jobId}} draft={form} setDraft={setForm} label="Confirmation evidence source" requireExternalHash={false}
          documentLabel="Confirmation evidence document" versionLabel="Confirmation evidence version"/></>:<>
        <label>Reply void reason<input required maxLength={500} value={form.reason} onChange={e=>set('reason',e.target.value)}/></label>
        <label>Reply void source<input required maxLength={200} value={form.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label></>}
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact reply action':form.action==='record_deficiency_reply'?'Save deficiency reply':
      form.action==='resolve_deficiency'?'Save carrier confirmation':'Confirm reply void'}</button>
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>setForm(null)}>Cancel reply action</button></form>}
  </>;
}
