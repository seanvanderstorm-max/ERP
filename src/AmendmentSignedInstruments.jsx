import React,{useState} from 'react';
import {SignedEvidenceSource,SignatureEvidenceFields} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {instrumentCommand,validInstrumentEvent,validInstrumentReport} from './lib/amendment-instruments.mjs';
import {amendmentText} from './lib/customer-amendments.mjs';
import {priceSourceKey} from './lib/amendment-pricing.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {centsToDollars} from './lib/supplement-format.mjs';

const kinds={original_signature:'Original signature',replacement:'Replacement',rescission:'Rescission'};
function SourceAllocations({items}){
  return items.length?<ul>{items.map(s=><li key={priceSourceKey(s)}>{scopeLineLabel(s)} · {signedDollars(s.amountCents)}</li>)}</ul>:<p>No source amounts allocated.</p>;
}
function Authority({title,value,api,ctx,job}){
  return <section aria-label={title}><h6>{title}</h6>
    {value?<><p>{kinds[value.kind]} · Authorized net change {signedDollars(value.netChangeCents)}</p>
      <p>Signed by {value.signerName} · Signed {value.signedDate} · Effective {value.effectiveDate}</p>
      <SignedEvidenceSource link={value.evidence} jobId={job.id} hashLabel="Signed authority file SHA-256" {...{api,ctx}}/>
      <details><summary>Authority sources</summary><p>Original signed decision revision {value.originalDecision?.revision} · {value.originalDecision?.sha256}</p>
        <p>Original customer-facing edition {value.originalEdition?.revision} · {value.originalEdition?.contentSha256}</p>
        <p>Authority SHA-256 <code>{value.sha256}</code></p><SourceAllocations items={value.sourceAllocations}/></details>
    </>:<p>No verified signed authority.</p>}
  </section>;
}
function InstrumentFacts({event:e,api,ctx,job}){
  return <article aria-label={'Signed instrument revision '+e.revision}><h6>Signed instrument revision {e.revision}</h6>
    <p>{kinds[e.changeType]} · {e.status} · {e.reason}</p>
    <p>Prior net {signedDollars(e.priorAuthority.netChangeCents)} · New net {signedDollars(e.netChangeCents)} · Change {signedDollars(e.deltaCents)}</p>
    <p>Signed by {e.signerName} · Signed {e.signedDate} · Effective {e.effectiveDate}</p>
    <SignedEvidenceSource link={e.evidence} jobId={job.id} hashLabel="Later signed file SHA-256" {...{api,ctx}}/>
    <p>Prior signed file SHA-256 <code>{e.priorAuthority.evidence.sha256}</code></p><SourceAllocations items={e.sourceAllocations}/>
    <p>Recorded by {e.recordedBy}{e.reviewNote&&' · Reviewed by '+e.actor+' · '+e.reviewNote}</p>
  </article>;
}
export default function AmendmentSignedInstruments({api,ctx,job,path,amendment,write,review,onFailure}){
  const endpoint=path+'/signed-instruments',flow=useAmendmentAction({api,ctx,path:endpoint,onFailure});
  const [report,setReport]=useState(null),[draft,setDraft]=useState(null),[mode,setMode]=useState(''),[note,setNote]=useState(''),[lastAction,setLastAction]=useState('');
  async function load(signal,more=false){
    const before=more?report.nextBeforeRevision:null,r=await api.request(endpoint+(before?'?beforeRevision='+before:''),{signal});
    if(!validInstrumentReport(r,amendment,before)||before&&r.sha256!==report.sha256)throw Error('Refresh the signed instruments to review the current authority.');
    if(!signal.aborted)setReport({...r,items:more?[...report.items,...r.items]:r.items});
  }
  function start(){
    const a=report.latestAuthority;
    setMode('record');setDraft({basis:report.sha256,priorSha256:a.sha256,changeType:'replacement',signerName:a.signerName,signedDate:'',effectiveDate:'',
      reason:'',net:'',evidence:{kind:'external_reference',reference:'',sha256:''},
      allocations:Object.fromEntries(a.sourceAllocations.map(s=>[priceSourceKey(s),centsToDollars(s.amountCents)]))});
  }
  function close(){setMode('');setDraft(null);setNote('');}
  function save(action){
    setLastAction(action);
    flow.commit(()=>{
      if(action==='record')return instrumentCommand(report,draft);
      if(!report.pending||report.sha256!==draft.basis||report.pending.recordedBy===ctx.subject)throw Error('Select an instrument recorded by another staff member.');
      return {action,expectedRevision:report.revision,expectedSha256:report.sha256,reviewNote:amendmentText(note,500,'the instrument review note')};
    },r=>validInstrumentEvent(r?.event,amendment)&&r.event.revision===report.revision+1&&r.event.status===({record:'recorded',verify:'verified',return:'returned'})[action],
    async(_,signal)=>{close();await load(signal);},load);
  }
  const set=(key,value)=>setDraft(d=>({...d,[key]:value})),stale=draft&&draft.basis!==report?.sha256;
  const reviewable=review&&report?.pending&&report.pending.recordedBy!==ctx.subject&&
    (report.pending.evidence.kind!=='job_document'||ctx.grants.includes('documents:read'));
  return <section aria-label="Later signed instruments"><h5>Later signed instruments</h5>
    <button type="button" disabled={flow.locked} className="button secondary" onClick={()=>flow.run(load)}>{report?'Refresh signed instruments':'Open signed instruments'}</button>
    {flow.busy&&<p role="status">Checking signed instruments…</p>}{flow.error&&<p role="alert">{flow.error}</p>}
    {report&&<>
      <Authority title="Original signed authority" value={report.originalAuthority} {...{api,ctx,job}}/>
      <Authority title="Latest verified authority" value={report.latestAuthority} {...{api,ctx,job}}/>
      <Authority title="Authority effective today" value={report.effectiveAuthority} {...{api,ctx,job}}/>
      {write&&report.latestAuthority&&!report.pending&&!mode&&<button type="button" disabled={flow.locked} className="button secondary" onClick={start}>Record later signed instrument</button>}
      {reviewable&&!mode&&<button type="button" disabled={flow.locked} className="button secondary" onClick={()=>{setMode('review');setDraft({basis:report.sha256});}}>Review signed instrument</button>}
      {mode==='record'&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save('record');}}><fieldset disabled={flow.locked||stale}>
        <legend>Record a later signed amendment instrument</legend>
        <label>Signed instrument type<select aria-label="Signed instrument type" value={draft.changeType} onChange={e=>set('changeType',e.target.value)}>
          <option value="replacement">Replacement</option><option value="rescission">Rescission</option></select></label>
        <label>Later instrument signer<input required maxLength={200} value={draft.signerName} onChange={e=>set('signerName',e.target.value)}/></label>
        <label>Later signing date<input required type="date" min={report.latestAuthority.signedDate} value={draft.signedDate} onChange={e=>set('signedDate',e.target.value)}/></label>
        <label>Instrument effective date<input required type="date" min={report.latestAuthority.effectiveDate} value={draft.effectiveDate} onChange={e=>set('effectiveDate',e.target.value)}/></label>
        <label>Instrument reason<input required maxLength={500} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>
        {draft.changeType==='replacement'?<><label>Replacement net change<input required inputMode="decimal" value={draft.net} onChange={e=>set('net',e.target.value)}/></label>
          {report.candidates.map(c=><label key={priceSourceKey(c)}>Replacement source allocation {scopeLineLabel(c)} · Available {signedDollars(c.availableCents)}
            <input aria-label={'Replacement source allocation '+scopeLineLabel(c)} inputMode="decimal" placeholder="0.00" value={draft.allocations[priceSourceKey(c)]??''}
              onChange={e=>set('allocations',{...draft.allocations,[priceSourceKey(c)]:e.target.value})}/></label>)}</>:
          <p>Rescission sets the signed amendment net change to $0.00 on the verified effective date.</p>}
        <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Later signed evidence source"/>
        <button className="button primary">Save signed instrument</button>
      </fieldset></form>}
      {mode==='review'&&<fieldset disabled={flow.locked||stale}><legend>Review later signed evidence</legend>
        {report.pending&&<InstrumentFacts event={report.pending} {...{api,ctx,job}}/>}
        <label>Instrument review note<input required maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
        <button type="button" className="button primary" onClick={()=>save('verify')}>Verify signed instrument</button>{' '}
        <button type="button" className="button secondary" onClick={()=>save('return')}>Return signed instrument</button></fieldset>}
      {stale&&<p>The signed authority changed. Cancel the entry to review its current version.</p>}
      {mode&&!flow.uncertain&&<button type="button" disabled={flow.busy} className="text-button" onClick={close}>Cancel signed instrument entry</button>}
      {flow.uncertain&&<button type="button" disabled={flow.busy} className="button secondary" onClick={()=>save(lastAction)}>Retry exact signed instrument</button>}
      {report.items.filter(e=>mode!=='review'||e.id!==report.pending?.id).map(e=><InstrumentFacts event={e} key={e.id} {...{api,ctx,job}}/>)}
      {report.nextBeforeRevision&&<button type="button" className="text-button" disabled={flow.locked} onClick={()=>flow.run(s=>load(s,true))}>Load earlier signed instruments</button>}
    </>}
  </section>;
}
