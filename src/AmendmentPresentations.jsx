import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {presentationChannels,presentationCommand,validPresentationPage,validPresentationReceipt} from './lib/amendment-presentations.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';

export default function AmendmentPresentations({api,ctx,path,amendment,write,onChanged,onFailure}){
  const endpoint=path+'/presentations',flow=useAmendmentAction({api,ctx,path:endpoint,onFailure});
  const [report,setReport]=useState(null),[draft,setDraft]=useState(null);
  async function load(signal,more=false){
    const before=more?report.nextBeforeRevision:null,data=await api.request(endpoint+(before?'?beforeRevision='+before:''),{signal});
    if(!validPresentationPage(data,amendment.amendmentId,before)||before&&data.sha256!==report.sha256)
      throw Error('Refresh the presentation receipts to review the current records.');
    if(!signal.aborted)setReport({...data,items:more?[...report.items,...data.items]:data.items});
  }
  function start(replacing=false){
    const timeZone='America/Chicago';
    const edition=replacing?report.replacementEdition:report.eligibleEdition;
    setDraft({basis:report.sha256,editionSha256:edition.sha256,action:replacing?'replace':'record',replacementReason:'',
      decisionRevision:report.decisionRevision,decisionSha256:report.decisionSha256,recipientName:'',
      intendedSigner:report.latest?.intendedSigner??'',presentedDate:submissionCalendarDate(Date.now(),timeZone),channel:'',sourceReference:'',timeZone});
  }
  function save(){
    flow.commit(()=>presentationCommand(report,draft),r=>validPresentationReceipt(r?.event,amendment.amendmentId)&&
      r.event.editionSha256===draft.editionSha256&&r.event.revision===report.revision+1,async(_,signal)=>{setDraft(null);onChanged();await load(signal);},load);
  }
  const replacing=draft?.action==='replace',selectedEdition=replacing?report?.replacementEdition:report?.eligibleEdition;
  const stale=draft&&(draft.basis!==report?.sha256||draft.editionSha256!==selectedEdition?.sha256||replacing&&draft.decisionSha256!==report?.decisionSha256);
  const set=(key,value)=>setDraft(d=>({...d,[key]:value}));
  return <section aria-label="Customer presentation receipts"><h5>Customer presentation receipts</h5>
    <button type="button" className="button secondary" disabled={flow.locked} onClick={()=>flow.run(load)}>{report?'Refresh presentation receipts':'Open presentation receipts'}</button>
    {flow.busy&&<p role="status">Checking presentation receipts…</p>}{flow.error&&<p role="alert">{flow.error}</p>}
    {report&&<>
      {report.eligibleEdition?<p>Current customer-facing edition {report.eligibleEdition.revision} · File SHA-256 <code>{report.eligibleEdition.contentSha256}</code></p>:
        <p>A new presentation requires a saved edition from the current approval and an open customer decision.</p>}
      {write&&report.eligibleEdition&&!draft&&<button type="button" disabled={flow.locked} className="button secondary" onClick={()=>start()}>Record observed presentation</button>}
      {write&&report.replacementEdition&&report.latest&&!draft&&<button type="button" disabled={flow.locked} className="button secondary" onClick={()=>start(true)}>Replace pending presentation</button>}
      {draft&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save();}}><fieldset disabled={flow.locked||stale}>
        <legend>{replacing?'Record the actual replacement presentation':'Document a presentation that already took place'}</legend>
        {replacing&&<><p>Replaces presentation receipt {report.latest.revision} · Original intended signer {report.latest.intendedSigner}</p>
          <p>Replacement customer-facing edition {selectedEdition?.revision} · File SHA-256 <code>{selectedEdition?.contentSha256}</code></p>
          <label>Presentation replacement reason<input required maxLength={500} value={draft.replacementReason} onChange={e=>set('replacementReason',e.target.value)}/></label></>}
        <label>Recipient name<input required maxLength={200} value={draft.recipientName} onChange={e=>set('recipientName',e.target.value)}/></label>
        <label>Intended customer signer<input required maxLength={200} value={draft.intendedSigner} onChange={e=>set('intendedSigner',e.target.value)}/></label>
        <label>Presentation date<input type="date" required value={draft.presentedDate} onChange={e=>set('presentedDate',e.target.value)}/></label>
        <label>Presentation time zone<input required value={draft.timeZone} onChange={e=>set('timeZone',e.target.value)}/></label>
        <label>Presentation channel<select aria-label="Presentation channel" required value={draft.channel} onChange={e=>set('channel',e.target.value)}>
          <option value="">Choose the observed channel</option>{Object.entries(presentationChannels).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
        <label>Presentation evidence reference<input required maxLength={200} value={draft.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
        <button className="button primary">{replacing?'Save replacement presentation':'Save presentation receipt'}</button>
      </fieldset>{stale&&<p>The eligible edition or receipt changed. Cancel this entry and review the latest records.</p>}
        {!flow.uncertain&&<button type="button" className="text-button" disabled={flow.busy} onClick={()=>setDraft(null)}>Cancel presentation receipt</button>}
        {flow.uncertain&&<button type="button" className="button secondary" disabled={flow.busy} onClick={save}>Retry exact presentation receipt</button>}
      </form>}
      {!report.items.length&&<p>No customer presentation has been recorded for this amendment.</p>}
      {report.items.map(r=><article key={r.id} aria-label={'Presentation receipt '+r.revision}><h6>Presentation receipt {r.revision}</h6>
        {r.action==='replace'&&<><p>Replaces presentation receipt {r.replacesPresentation.revision} · {r.replacementReason}</p>
          {r.counteroffer&&<p>Linked customer counteroffer revision {r.counteroffer.revision}</p>}</>}
        <p>Recipient {r.recipientName} · Intended signer {r.intendedSigner}</p>
        <p>{presentationChannels[r.channel]} · {r.presentedDate} ({r.timeZone}) · {r.sourceReference}</p>
        <p>Customer-facing edition {r.editionRevision} · File SHA-256 <code>{r.contentSha256}</code></p>
        <p>Edition SHA-256 <code>{r.editionSha256}</code></p><p>When presented · <span>Pending customer decision</span></p>
        <p>Recorded by {r.actor} · {new Date(r.createdAt).toLocaleString()}</p></article>)}
      {report.nextBeforeRevision&&<button type="button" disabled={flow.locked} className="text-button" onClick={()=>flow.run(signal=>load(signal,true))}>Load earlier presentation receipts</button>}
    </>}
  </section>;
}
