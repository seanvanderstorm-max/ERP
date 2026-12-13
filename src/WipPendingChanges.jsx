import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {SignedChangeFacts} from './WipSignedChanges.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {validPin,same} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {authenticSignedChange,bridgePath} from './lib/wip-price-bridge.mjs';
import {authenticPending,closePending,pendingCommand,pendingDisposition,pendingDraft,pendingKinds,pendingPage,pendingPath,pendingSources,validPendingComparison,verifyPendingClaimProof} from './lib/wip-pending-prices.mjs';

const amount=v=>v===null?'Amount not stated':signedDollars(v);
function ClaimProof({api,ctx,job,source:s,evidence:e}){
  return <section aria-label="Pending claim source evidence"><h6>{e.title}</h6><p>{s.reference} · {pendingSources[s.sourceKind]} · Register status {s.status.replaceAll('_',' ')} · {amount(s.amountCents)}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{e.description}</p>
    {s.sourceKind==='pending_supplement'?<><p>Requested {amount(e.requestedCents)}{e.responseCents!=null?' · Response '+amount(e.responseCents):''} · Recorded {e.recordedAt}</p>
      <p>Supplement revision {s.revision} · <code>{e.versionSha256}</code></p></>:
      <><p>Unsigned amendment revision {s.revision} · <code>{e.amendmentSha256}</code></p><p>Supplement edition {e.supplementEdition.revision} · {e.supplementEdition.title} · <code>{e.supplementEdition.sha256}</code></p>
        {e.pricing&&<p>Priced additions {signedDollars(e.pricing.additionsCents)} · Deductions {signedDollars(e.pricing.deductionsCents)} · Alternates {signedDollars(e.pricing.alternatesCents)} · Proposed net {signedDollars(e.pricing.netChangeCents)}</p>}
        {e.decision&&<><p>{e.decision.status.replaceAll('_',' ')} · {e.decision.recordedAt} · {e.decision.sourceReference}</p>
          {e.decision.evidence&&<SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.decision.evidence}/>}</>}</>}
    <p>Source SHA-256 <code>{s.sha256}</code></p></section>;
}
export function PendingPriceComparison({api,ctx,job,cutoff,onFailure}){
  const path=bridgePath(job,cutoff)+'/pending',action=useAmendmentAction({api,ctx,path,onFailure}),[report,setReport]=useState(null),[selected,setSelected]=useState(null);
  async function open(signal){
    const r=await api.request(path,{signal});if(!validPendingComparison(r,job,cutoff))throw Error('The pending price comparison could not be verified for this job and date.');
    if(!signal.aborted){setReport(r);setSelected(null);}
  }
  async function source(signal,row){
    const r=await api.request(row.apiPath,{signal});
    if(row.sourceKind==='pending_supplement'||row.sourceKind==='unsigned_customer_change'){
      if(!same(row,r.source)||!await verifyPendingClaimProof(row,r))throw Error('The observed insurance source differs from this cutoff.');
      if(!signal.aborted)setSelected({native:r});return;
    }
    const e=r?.event,signed=row.sourceKind==='signed_change_awaiting_review';
    if(!(signed?await authenticSignedChange(e,job):await authenticPending(e,job))||e.id!==row.id||e.revision!==row.revision||e.sha256!==row.sha256||
      e.changeId!==row.changeId||e.data.amountCents!==row.amountCents||e.data.reference!==row.reference)throw Error('The observed source differs from this comparison.');
    if(!signal.aborted)setSelected({event:e,signed});
  }
  return <section aria-label="Pending changes at cutoff"><h6>Pending changes at cutoff</h6>
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(open)}>{report?'Refresh pending comparison':'Compare pending changes'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{report&&<>
      {report.accepted?<><p>Saved approved contract price · {signedDollars(report.accepted.closingCents)} · Edition {report.accepted.revision}</p>
        <p>Saved price bridge SHA-256 <code>{report.accepted.sha256}</code></p></>:<p>No saved approved price bridge is available for this cutoff.</p>}
      {(report.claimScope==='restricted'||report.jobScope==='restricted')&&<p>Additional permissions are required to see all pending sources for this job.</p>}
      {report.items.length?<table><caption>Potential changes outside approved price</caption><thead><tr><th>Source</th><th>Type</th><th>Register status</th><th>Source date</th><th>Potential amount</th></tr></thead>
        <tbody>{report.items.map(v=><tr key={v.apiPath}><th scope="row"><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>source(s,v))}>
          Open pending source {v.reference}</button></th><td>{pendingSources[v.sourceKind]}{v.economicKey&&report.items.some(other=>other!==v&&other.economicKey===v.economicKey)&&<div>Also reported on the same supplement</div>}</td>
          <td>{v.status.replaceAll('_',' ')}</td><td>{v.asOfDate}</td><td>{amount(v.amountCents)}</td></tr>)}</tbody></table>:<p>No unresolved price changes in the visible sources for this cutoff.</p>}
      {selected&&<section aria-label="Original pending price source"><h6>Original pending price source</h6>
        {selected.native?<ClaimProof {...{api,ctx,job}} {...selected.native}/>:selected.signed?<SignedChangeFacts {...{api,ctx,job}} event={selected.event}/>:<Observation {...{api,ctx,job}} event={selected.event}/>}</section>}
    </>}</section>;
}
function Observation({api,ctx,job,event:e}){
  const d=e.data,r=e.resolution;
  return <section aria-label={'Pending change observation '+e.revision}><h6>{d.reference} · {amount(d.amountCents)}</h6>
    <p>{pendingKinds[d.kind]} · {e.status} · {d.sourceParty} · Observed {d.observedDate}</p><p style={{whiteSpace:'pre-wrap'}}>{d.description}</p>
    {d.reason&&<p>Revision reason · {d.reason}</p>}<SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={d.evidence} downloadLabel="Download pending change evidence"/>
    {r&&<><p>{pendingDisposition[r.disposition]} · {r.resolvedDate}</p><p style={{whiteSpace:'pre-wrap'}}>{r.reason}</p><SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={r.evidence} downloadLabel="Download pending resolution evidence"/></>}
    <p>Recorded by {e.actor} · Edition {e.revision} · <code>{e.sha256}</code></p></section>;
}
function PendingEditor({api,ctx,job,prior,mode,reload,close,onFailure}){
  const path=pendingPath(job)+(prior?'/'+prior.changeId:''),action=useAmendmentAction({api,ctx,path,onFailure}),resolving=mode==='resolve';
  const [d,setDraft]=useState(()=>({...pendingDraft(prior),disposition:'settled',resolvedDate:''}));
  const set=(k,v)=>setDraft(s=>({...s,[k]:v}));
  function submit(e){e.preventDefault();action.commit(()=>resolving?closePending(prior,d,promiseDay()):pendingCommand(prior,d,promiseDay()),(r,c)=>{
    const v=r?.event;if(!validPin(v)||v.jobId!==job.id||v.customerId!==job.customerId||v.action!==c.action||v.revision!==c.expectedRevision+1||v.previousSha256!==c.expectedSha256||prior&&v.changeId!==prior.changeId)return false;
    return resolving?v.status==='closed'&&v.resolution?.disposition===c.disposition&&v.resolution.resolvedDate===c.resolvedDate&&v.resolution.reason===c.reason&&same(v.resolution.evidence,c.evidence):
      v.status==='open'&&['kind','reference','sourceParty','observedDate','amountCents','description','reason'].every(k=>v.data?.[k]===c[k])&&same(v.data.evidence,c.evidence);
  },async(r,s)=>{await reload(s,r.event.changeId);close();},s=>reload(s,prior?.changeId));}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{resolving?'Resolve the observed change':'Record potential contract price change'}</legend>
    {resolving?<><label>Resolution disposition<select aria-label="Resolution disposition" value={d.disposition} onChange={e=>set('disposition',e.target.value)}>{Object.entries(pendingDisposition).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
      <label>Resolution date<input required type="date" min={prior.data.observedDate} max={promiseDay()} value={d.resolvedDate} onChange={e=>set('resolvedDate',e.target.value)}/></label>
      <label>Pending resolution reason<textarea required maxLength={1000} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label></>:
    <><label>Pending change type<select aria-label="Pending change type" value={d.kind} onChange={e=>set('kind',e.target.value)}>{Object.entries(pendingKinds).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
      <label>Pending change reference<input required maxLength={160} value={d.reference} onChange={e=>set('reference',e.target.value)}/></label>
      <label>Source party<input required maxLength={200} value={d.sourceParty} onChange={e=>set('sourceParty',e.target.value)}/></label>
      <label>Observation date<input required type="date" max={promiseDay()} value={d.observedDate} onChange={e=>set('observedDate',e.target.value)}/></label>
      <label>Potential change amount<input inputMode="text" placeholder="Leave blank if unstated" value={d.amount} onChange={e=>set('amount',e.target.value)}/></label>
      <label>Pending change description<textarea required maxLength={1000} value={d.description} onChange={e=>set('description',e.target.value)}/></label>
      {prior&&<label>Pending change revision reason<input required maxLength={500} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>}</>}
    <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label={resolving?'Resolution evidence source':'Pending evidence source'}/>
    </fieldset>{action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact observation':resolving?'Save pending resolution':'Save pending job change'}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={close}>Cancel pending change entry</button></form>;
}
export default function WipPendingChanges({api,ctx,job,onFailure}){
  const path=pendingPath(job),action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[detail,setDetail]=useState(null),[editor,setEditor]=useState(null);
  const [version,setVersion]=useState('1'),[record,setRecord]=useState(null);
  async function list(signal,more){
    const after=more?page.nextAfterId:null,q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
    const r=await api.request(path+'?'+q,{signal});if(!await pendingPage(r,job,after))throw Error('The pending change register could not be verified.');
    if(!signal.aborted)setPage(prev=>({...r,items:[...(more?prev.items:[]),...r.items]}));
  }
  async function open(signal,id){
    const r=await api.request(path+'/'+id,{signal});if(!await authenticPending(r?.latest,job)||r.latest.changeId!==id||typeof r.canRecord!=='boolean'||typeof r.canClose!=='boolean')throw Error('The pending change could not be verified.');
    if(!signal.aborted){setDetail(r);setEditor(null);setRecord(null);setVersion(String(r.latest.revision));}
  }
  async function reload(signal,id){await list(signal,false);if(id)await open(signal,id);}
  async function history(signal){
    const n=Number(version);if(!Number.isSafeInteger(n)||n<1||n>detail.latest.revision)throw Error('Select a saved observation edition.');
    const r=await api.request(path+'/'+detail.latest.changeId+'/revisions/'+n,{signal});if(!await authenticPending(r?.event,job)||r.event.changeId!==detail.latest.changeId||r.event.revision!==n)throw Error('The historical observation could not be verified.');
    if(!signal.aborted)setRecord(r.event);
  }
  return <section aria-label="Pending job changes"><h4>Pending job changes</h4>
    <button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(s=>reload(s,detail?.latest.changeId))}>{page?'Refresh pending job changes':'Open pending job changes'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<>{page.scope==='restricted'&&<p>Private pending change sources require document access.</p>}
      {page.canRecord&&!editor&&<button className="text-button" type="button" onClick={()=>setEditor('new')}>Record pending job change</button>}
      {page.items.length?<ul>{page.items.map(v=><li key={v.changeId}><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,v.changeId))}>Open pending change {v.data.reference}</button> · {v.status} · {amount(v.data.amountCents)}</li>)}</ul>:<p>No pending change observations visible on this page.</p>}
      {page.nextAfterId&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>list(s,true))}>Load more pending job changes</button>}
      {detail&&<section aria-label={'Opened pending change '+detail.latest.data.reference}><Observation {...{api,ctx,job}} event={detail.latest}/>
        {!editor&&detail.canRecord&&<button type="button" className="text-button" onClick={()=>setEditor('revise')}>{detail.latest.status==='closed'?'Reopen pending change':'Revise pending change'}</button>}
        {!editor&&detail.canClose&&<button type="button" className="text-button" onClick={()=>setEditor('resolve')}>Resolve pending change</button>}
        {detail.latest.revision>1&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(history);}}>
          <label>Pending change edition to open<input type="number" min={1} required max={detail.latest.revision} value={version} onChange={e=>{setVersion(e.target.value);setRecord(null);}}/></label>
          <button className="text-button" disabled={action.locked}>Open pending change edition</button></form>}
        {record&&<section aria-label="Historical pending change"><Observation {...{api,ctx,job}} event={record}/></section>}</section>}
      {editor&&<PendingEditor key={editor} {...{api,ctx,job,onFailure,reload}} mode={editor} prior={editor==='new'?null:detail.latest} close={()=>setEditor(null)}/>}</>}</section>;
}
