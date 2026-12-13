import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {PacketFacts} from './DepreciationPackets.jsx';
import {filingChannels,filingCommand} from './lib/depreciation-filings.mjs';
import {validPacket} from './lib/depreciation-packets.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const blank=()=>({action:'record_filing',packetVersion:'',reviewSha256:null,carrierReference:'',filedDate:'',channel:'',recipientName:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
export function FilingFacts({filing:f}){
  return <><p>Filed {f.filedDate} · Carrier reference {f.carrierReference} · {f.status==='voided'?'Voided':'Recorded'}</p>
    <p>Packet version {f.packetVersion} · {f.title} · {signedDollars(f.totalRequestedCents)}</p>
    <p>{f.channel?filingChannels[f.channel]:'Channel not stated'} · {f.recipientName??'Recipient not stated'} · {f.evidence.reference??f.evidence.versionId}</p>
    {f.voided&&<p>Voided · {f.voided.reason} · {f.voided.sourceReference} · {f.voided.actor}</p>}</>;
}
export default function DepreciationFilings({api,ctx,claim,path,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),state=report.filings,candidates=report.filingCandidates;
  const [draft,setDraft]=useState(blank),[correction,setCorrection]=useState(null),[opened,setOpened]=useState(null);
  const put=(k,v)=>setDraft(d=>({...d,[k]:v})),job={id:claim.jobId},today=submissionCalendarDate(Date.now(),'America/Chicago');
  const chosen=candidates.find(c=>String(c.packetVersion)===draft.packetVersion),review=report.file.packetReviews?.items.find(v=>v.event.sha256===chosen?.review.sha256);
  async function refresh(signal){setCorrection(null);setDraft(blank());setOpened(null);await reload(signal);}
  function save(e,form){
    e.preventDefault();action.commit(()=>filingCommand(report,form,today),(r,cmd)=>{
      const v=r?.event;if(!validDepreciationEvent(v,claim)||v.fileId!==report.file.fileId||v.action!==cmd.action||v.revision!==cmd.expectedRevision+1||v.previousSha256!==cmd.expectedSha256)return false;
      const d=v.data;if(cmd.action==='void_filing_receipt')return ['filingId','filingSha256','reason','sourceReference'].every(k=>d[k]===cmd[k]);
      return d.packet.sha256===cmd.packetSha256&&d.review.sha256===cmd.reviewSha256&&['packetVersion','carrierReference','filedDate','channel','recipientName'].every(k=>d[k]===cmd[k])&&canonicalReportJson(d.evidence)===canonicalReportJson(cmd.evidence);
    },async(_,signal)=>refresh(signal),refresh);
  }
  function openPacket(f){
    action.run(async signal=>{
      const r=await api.request(path+'/packets/'+f.packetVersion,{signal}),p=r?.packet;
      if(!validPacket(p,report.file)||canonicalReportJson(p.event)!==canonicalReportJson(f.packet)||p.version!==f.packetVersion||p.totalRequestedCents!==f.totalRequestedCents||p.title!==f.title)
        throw Error('The filed packet could not be verified against its receipt.');
      if(!signal.aborted)setOpened({filingId:f.filingId,packet:p});
    });
  }
  return <section aria-label="Depreciation filing receipts"><h4>Depreciation filing receipts</h4>
    {state.current?<p>Current filed packet · Version {state.current.packetVersion} · {state.current.carrierReference} · {signedDollars(state.current.totalRequestedCents)}</p>:<p>No filing receipt recorded.</p>}
    {action.error&&<p role="alert">{action.error}</p>}
    {report.canRecordFiling&&!correction&&<form className="protected-form" onSubmit={e=>save(e,draft)}><fieldset disabled={action.locked}><legend>Observed filing</legend>
      <label>Accepted packet to file<select required aria-label="Accepted packet to file" value={draft.packetVersion} onChange={e=>{
        const selected=candidates.find(v=>String(v.packetVersion)===e.target.value);setDraft({...draft,packetVersion:e.target.value,reviewSha256:selected?.review.sha256??null});}}>
        <option value="">Select an accepted edition</option>{candidates.map(c=><option value={String(c.packetVersion)} key={c.packetVersion}>Version {c.packetVersion} · {c.title} · {signedDollars(c.totalRequestedCents)}</option>)}</select></label>
      <label>Carrier filing reference<input required maxLength={200} value={draft.carrierReference} onChange={e=>put('carrierReference',e.target.value)}/></label>
      <label>Actual filing date<input required type="date" min={review?submissionCalendarDate(review.createdAt,'America/Chicago'):undefined} max={today} value={draft.filedDate} onChange={e=>put('filedDate',e.target.value)}/></label>
      <label>Filing channel<select aria-label="Filing channel" value={draft.channel} onChange={e=>put('channel',e.target.value)}><option value="">Not stated</option>
        {Object.entries(filingChannels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>Filing recipient<input maxLength={200} value={draft.recipientName} onChange={e=>put('recipientName',e.target.value)}/></label>
      <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Filing evidence source" requireExternalHash={false} documentLabel="Filing evidence document" versionLabel="Filing evidence version"/>
      </fieldset><button className="button primary" disabled={action.busy||!chosen}>{action.uncertain?'Retry exact filing receipt':'Record filing receipt'}</button></form>}
    {state.items.map(f=><article aria-label={'Filing receipt '+f.carrierReference} key={f.filingId}><h5>{f.carrierReference}</h5><FilingFacts filing={f}/>
      {f.evidence.kind==='job_document'&&<SignedEvidenceSource link={f.evidence} jobId={claim.jobId} {...{api,ctx}} downloadLabel="Download filing evidence"/>}
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>openPacket(f)}>Open filed packet</button>
      {opened?.filingId===f.filingId&&<section aria-label={'Packet for filing '+f.carrierReference}><PacketFacts packet={opened.packet} {...{api,ctx}} jobId={claim.jobId}/></section>}
      {report.voidableFilingIds&&f.status==='recorded'&&!report.voidableFilingIds.includes(f.filingId)&&<p>{report.carrierDecisions?.items.some(d=>d.status==='recorded'&&d.filingId===f.filingId)?
        'A recorded carrier decision references this filing.':'A retained carrier deficiency references this filing.'}</p>}
      {report.canVoidFiling&&f.status==='recorded'&&(!report.voidableFilingIds||report.voidableFilingIds.includes(f.filingId))&&!correction&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>setCorrection({action:'void_filing_receipt',filingId:f.filingId,filingSha256:f.event.sha256,reason:'',sourceReference:''})}>Void filing receipt</button>}
      {correction?.filingId===f.filingId&&<form className="protected-form" onSubmit={e=>save(e,correction)}><fieldset disabled={action.locked}><legend>Correct filing receipt</legend>
        <label>Filing void reason<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
        <label>Filing void source<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact filing correction':'Confirm filing void'}</button>
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>setCorrection(null)}>Cancel filing correction</button></form>}
    </article>)}
  </section>;
}
