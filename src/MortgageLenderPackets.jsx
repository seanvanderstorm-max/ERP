import React,{useState} from 'react';
import {SignedEvidenceSource} from './AmendmentBase.jsx';
import {lenderChannels,lenderPacketCommand} from './lib/mortgage-lender-packets.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const blank=()=>({recipientName:'',channel:'lender_portal',deliveredDate:'',deliveryReference:'',documents:[]});
export default function MortgageLenderPackets({api,ctx,path,claim,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),[form,setForm]=useState(blank),[correction,setCorrection]=useState(null);
  const canRead=ctx.grants.includes('documents:read'),eligible=report.documentChecklist.items.filter(r=>r.status==='completed');
  function toggle(r,checked){
    const ref={itemId:r.itemId,completionSha256:r.completion.event.sha256};
    setForm(f=>({...f,documents:checked?[...f.documents.filter(d=>d.itemId!==r.itemId),ref]:f.documents.filter(d=>d.itemId!==r.itemId)}));
  }
  function submit(e,draft){
    e.preventDefault();
    action.commit(()=>lenderPacketCommand(report,draft,canRead),(r,cmd)=>{
      const event=r?.event;if(!validMortgageChange(event,claim,report.caseId)||event.action!==cmd.action||event.previousSha256!==cmd.expectedSha256||event.revision!==cmd.expectedRevision+1)return false;
      const data=event.data;
      return cmd.action==='void_packet_observation'?['packetId','packetSha256','reason','sourceReference'].every(k=>data[k]===cmd[k]):
        ['recipientName','channel','deliveredDate','deliveryReference'].every(k=>data[k]===cmd[k])&&data.documents.length===cmd.documents.length&&
        cmd.documents.every((ref,i)=>ref.itemId===data.documents[i].itemId&&ref.completionSha256===data.documents[i].completion.sha256);
    },async(_,signal)=>{setForm(blank());setCorrection(null);await reload(signal);},reload);
  }
  return <section aria-label="Lender packet deliveries"><h5>Lender packet deliveries</h5>
    <p>Record an observed delivery and the documents it contained.</p>{action.error&&<p role="alert">{action.error}</p>}
    {report.packets.items.map(p=><article key={p.packetId} aria-label={'Lender packet '+p.deliveryReference}><h6>{p.deliveryReference}</h6>
      <p>{p.status==='recorded'?'Recorded':'Voided'} · {p.deliveredDate} · {lenderChannels[p.channel]} · Recipient {p.recipientName}</p>
      <ol>{p.documents.map(row=><li key={row.itemId}><strong>{row.documentName}</strong> · {row.ownerName} · Received {row.completedDate}
        <details><summary>Delivered document source</summary><p>Request revision {row.request.revision} · Completion revision {row.completion.revision} · <code>{row.completion.sha256}</code></p>
          {row.evidence.kind==='external_reference'&&!row.evidence.sha256?<p>External evidence {row.evidence.reference}</p>:
            <SignedEvidenceSource {...{api,ctx}} jobId={claim.jobId} link={row.evidence} downloadLabel="Download delivered document version"/>}</details></li>)}</ol>
      {p.voided&&<p>Voided by {p.voided.actor} · {p.voided.reason} · {p.voided.sourceReference}</p>}
      {report.packetsWithDocumentIssues?.includes(p.packetId)&&<p>A lender document issue cites this delivery.</p>}
      {report.canVoidPacketObservation&&p.status==='recorded'&&!report.packetsWithDocumentIssues?.includes(p.packetId)&&!correction&&<button type="button" disabled={action.locked} className="text-button"
        onClick={()=>setCorrection({packetId:p.packetId,reason:'',sourceReference:''})}>Void delivery observation</button>}
      {correction?.packetId===p.packetId&&p.status==='recorded'&&<form className="protected-form" onSubmit={e=>submit(e,correction)}>
        <fieldset disabled={action.locked}><legend>Correct the delivery record</legend>
          <label>Void reason<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
          <label>Void source reference<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label>
        </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact delivery correction':'Save voided delivery observation'}</button>
        <button type="button" disabled={action.locked} className="text-button" onClick={()=>setCorrection(null)}>Cancel delivery correction</button></form>}
    </article>)}
    {!report.packets.count&&<p>No lender packet deliveries have been recorded.</p>}
    {!report.canDeliverPacket&&!eligible.length&&<p>Complete a lender document request before recording a delivery.</p>}
    {report.canDeliverPacket&&!correction&&(!eligible.length?<p>Complete a lender document request to include it in a delivery.</p>:
      <form className="protected-form" onSubmit={e=>submit(e,form)}><fieldset disabled={action.locked}><legend>Observed lender delivery</legend>
        {eligible.map(r=><label key={r.itemId}><input type="checkbox" aria-label={'Include '+r.documentName+' in lender packet'} checked={form.documents.some(s=>s.itemId===r.itemId&&s.completionSha256===r.completion.event.sha256)}
          disabled={r.completion.evidence.kind==='job_document'&&!canRead} onChange={e=>toggle(r,e.target.checked)}/>
          {r.documentName} · {r.ownerName} · Received {r.completion.completedDate}{r.completion.evidence.kind==='job_document'&&!canRead?' · Document read access required':''}</label>)}
        <label>Lender packet recipient<input required maxLength={200} value={form.recipientName} onChange={e=>setForm({...form,recipientName:e.target.value})}/></label>
        <label>Lender delivery channel<select aria-label="Lender delivery channel" value={form.channel} onChange={e=>setForm({...form,channel:e.target.value})}>
          {Object.entries(lenderChannels).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
        <label>Lender delivery date<input type="date" required max={report.documentChecklist.asOfDate} value={form.deliveredDate} onChange={e=>setForm({...form,deliveredDate:e.target.value})}/></label>
        <label>Lender delivery reference<input required maxLength={200} value={form.deliveryReference} onChange={e=>setForm({...form,deliveryReference:e.target.value})}/></label>
      </fieldset><button className="button primary" disabled={action.busy||!form.documents.length}>{action.uncertain?'Retry exact packet observation':'Record lender packet delivery'}</button></form>)}
  </section>;
}
