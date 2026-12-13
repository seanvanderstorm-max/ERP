import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {deficiencyCommand} from './lib/depreciation-deficiencies.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import DepreciationReplies from './DepreciationReplies.jsx';

const evidence=()=>({kind:'external_reference',reference:'',sha256:''});
const blank=()=>({action:'record_deficiency',filingId:'',filingSha256:null,itemName:'',requestText:'',carrierReference:'',noticeDate:'',dueDate:'',amount:'',evidence:evidence()});
export function DeficiencyFacts({row,filing}){
  return <><p>{row.status==='awaiting_carrier'?'Awaiting carrier':row.status[0].toUpperCase()+row.status.slice(1)} · {row.carrierReference} · Notice {row.noticeDate}</p>
    <p>{row.dueDate?'Due '+row.dueDate:'Due date not stated'} · {row.amountCents===null?'Amount not stated':'Carrier-stated amount '+signedDollars(row.amountCents)}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{row.requestText}</p>
    <p>Filing {filing.carrierReference} · Packet version {row.packetVersion} · Notice evidence {row.evidence.reference??row.evidence.versionId}</p>
    {row.closure&&<p>{row.status==='withdrawn'?'Carrier withdrawal '+row.closure.withdrawnDate:'Entry correction'} · {row.closure.reason} · {row.closure.sourceReference??row.closure.evidence?.reference??row.closure.evidence?.versionId} · {row.closure.actor}</p>}</>;
}
export default function DepreciationDeficiencies({api,ctx,claim,path,report,reload,onFailure,focusDeficiencyId}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),list=report.deficiencies,active=report.filings.items.filter(f=>f.status==='recorded');
  const [draft,setDraft]=useState(blank),[closure,setClosure]=useState(null),job={id:claim.jobId},today=submissionCalendarDate(Date.now(),'America/Chicago');
  const put=(k,v)=>setDraft(f=>({...f,[k]:v})),chosen=active.find(f=>f.filingId===draft.filingId);
  async function refresh(signal){setDraft(blank());setClosure(null);await reload(signal);}
  function save(e,form){
    e.preventDefault();action.commit(()=>deficiencyCommand(report,form,today),(response,cmd)=>{
      const v=response?.event;if(!validDepreciationEvent(v,claim)||v.fileId!==report.file.fileId||v.action!==cmd.action||v.revision!==cmd.expectedRevision+1||v.previousSha256!==cmd.expectedSha256)return false;
      return (cmd.action!=='record_deficiency'||v.data.filing.sha256===cmd.filingSha256)&&Object.keys(cmd).filter(k=>!['action','expectedRevision','expectedSha256','filingSha256'].includes(k))
        .every(k=>canonicalReportJson(cmd[k])===canonicalReportJson(v.data[k]));
    },async(_,signal)=>refresh(signal),refresh);
  }
  function begin(type,row){setClosure({action:type,deficiencyId:row.deficiencyId,deficiencySha256:row.event.sha256,withdrawnDate:'',reason:'',sourceReference:'',evidence:evidence()});}
  return <section aria-label="Carrier depreciation deficiencies"><h4>Carrier depreciation deficiencies</h4>
    <p>Open {list.openCount} · Withdrawn {list.withdrawnCount} · Voided {list.voidedCount}</p>{action.error&&<p role="alert">{action.error}</p>}
    {report.replySummary&&<p>Awaiting reply {report.replySummary.awaitingReplyCount} · Awaiting carrier {report.replySummary.awaitingCarrierCount} · Resolved {report.replySummary.resolvedCount}</p>}
    {report.canManageDeficiencies&&active.length>0&&!closure&&!focusDeficiencyId&&<form className="protected-form" onSubmit={e=>save(e,draft)}><fieldset disabled={action.locked}><legend>Item from carrier notice</legend>
      <label>Filing for deficiency<select required aria-label="Filing for deficiency" value={draft.filingId} onChange={e=>{
        const f=active.find(v=>v.filingId===e.target.value);setDraft({...draft,filingId:e.target.value,filingSha256:f?.event.sha256??null});}}>
        <option value="">Select filing receipt</option>{active.map(f=><option key={f.filingId} value={f.filingId}>{f.carrierReference} · Version {f.packetVersion} · {f.filedDate}</option>)}</select></label>
      <label>Deficiency item name<input required maxLength={200} value={draft.itemName} onChange={e=>put('itemName',e.target.value)}/></label>
      <label>Carrier request wording<textarea required maxLength={2000} value={draft.requestText} onChange={e=>put('requestText',e.target.value)}/></label>
      <label>Carrier deficiency reference<input required maxLength={200} value={draft.carrierReference} onChange={e=>put('carrierReference',e.target.value)}/></label>
      <label>Deficiency notice date<input type="date" required max={today} min={chosen?.filedDate} value={draft.noticeDate} onChange={e=>put('noticeDate',e.target.value)}/></label>
      <label>Deficiency due date<input type="date" value={draft.dueDate} onChange={e=>put('dueDate',e.target.value)}/></label>
      <label>Amount stated by carrier<input inputMode="decimal" value={draft.amount} onChange={e=>put('amount',e.target.value)}/></label>
      <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Deficiency evidence source" requireExternalHash={false} documentLabel="Deficiency evidence document" versionLabel="Deficiency evidence version"/>
    </fieldset><button className="button primary" disabled={action.busy||!chosen}>{action.uncertain?'Retry exact deficiency entry':'Save carrier deficiency'}</button></form>}
    {list.items.filter(row=>!focusDeficiencyId||row.deficiencyId===focusDeficiencyId).map(row=><article key={row.deficiencyId} aria-label={'Carrier deficiency '+row.itemName}><h5>{row.itemName}</h5><DeficiencyFacts row={row} filing={report.filings.items.find(f=>f.filingId===row.filingId)}/>
      {row.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={row.evidence} downloadLabel="Download carrier deficiency evidence"/>}
      {row.closure?.evidence?.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={row.closure.evidence} downloadLabel="Download carrier withdrawal evidence"/>}
      {report.replySummary&&<DepreciationReplies {...{api,ctx,claim,path,report,row,reload,onFailure}}/>}
      {report.canManageDeficiencies&&['open','awaiting_carrier'].includes(row.status)&&!closure&&<>
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>begin('withdraw_deficiency',row)}>Record carrier withdrawal</button>
        {!row.activeReply&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>begin('void_deficiency',row)}>Void erroneous deficiency</button>}</>}
      {closure?.deficiencyId===row.deficiencyId&&<form className="protected-form" onSubmit={e=>save(e,closure)}><fieldset disabled={action.locked}><legend>{row.itemName}</legend>
        <label>Deficiency closure reason<input maxLength={500} required value={closure.reason} onChange={e=>setClosure({...closure,reason:e.target.value})}/></label>
        {closure.action==='withdraw_deficiency'?<><label>Deficiency withdrawal date<input required type="date" min={row.noticeDate} max={today} value={closure.withdrawnDate} onChange={e=>setClosure({...closure,withdrawnDate:e.target.value})}/></label>
          <SignatureEvidenceFields {...{api,ctx,job}} draft={closure} setDraft={setClosure} label="Withdrawal evidence source" requireExternalHash={false}
            documentLabel="Withdrawal evidence document" versionLabel="Withdrawal evidence version"/></>:<label>Deficiency void source<input maxLength={200} required value={closure.sourceReference} onChange={e=>setClosure({...closure,sourceReference:e.target.value})}/></label>}
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact deficiency closure':closure.action==='withdraw_deficiency'?'Confirm carrier withdrawal':'Confirm deficiency void'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setClosure(null)}>Cancel deficiency closure</button></form>}
    </article>)}
  </section>;
}
