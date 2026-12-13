import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {handoffSections,handoffSelection,jobHandoffGrants,jobHandoffPath,verifiedHandoffFile,verifyDatedHandoff} from './lib/dated-collections-handoff.mjs';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {EvidenceFacts} from './CollectionDisputeInvoice.jsx';
import DatedCollectionSource from './DatedCollectionSource.jsx';
const money=v=>v===null?'Needs reconciliation':signedDollars(v);
const kinds={dispute:'Invoice dispute',promise:'Payment promise',held_check:'Held check',depreciation:'Depreciation file'};
const heldAmounts={grossHeldCents:'Gross still held',supersededCents:'Superseded held',netObservedHeldCents:'Observed held after superseded checks',availableCents:'Available held',disputedCents:'Disputed held',returnedHeldCents:'Held solely for bank return',releasedCents:'Previously released'};
const cashAmounts={recordedReceiptCents:'Recorded external receipts',nativePreparationReceiptCents:'RoofUs-only prepared receipts',externallyAppliedToJobCents:'Externally applied to this job',nativeOnlyAppliedToJobCents:'RoofUs-only applications to this job',matchedApplicationCents:'Matched to collection cases'};
function Amounts({labels,values}){return <dl>{Object.entries(labels).map(([key,label])=><React.Fragment key={key}><dt>{label}</dt><dd>{money(values[key])}</dd></React.Fragment>)}</dl>;}
function CheckSources({sources}){
  return <section aria-label="Observed check sources"><h5>Observed check sources</h5>{sources.length===0&&<p>No held check recorded by this cutoff.</p>}
    {sources.map(s=><details key={s.checkId}><summary>Check source {s.checkReference}</summary>
      <p>{s.checkDate} · {s.sourceReference} · Original check face {money(s.faceCents)}</p>
      <p>Still held {money(s.grossHeldCents)} · Previously released {money(s.releasedCents)} · Available held {money(s.availableCents)}</p>
      <p>Original check revision {s.registration.revision} · <code>{s.registration.sha256}</code></p>
      {s.stop&&<p>Stop evidence · Revision {s.stop.revision} · <code>{s.stop.sha256}</code> · Disputed {money(s.disputedCents)}</p>}
      {s.returned&&<p>Return evidence · Revision {s.returned.revision} · <code>{s.returned.sha256}</code> · Held solely for bank return {money(s.returnedHeldCents)}</p>}
      {s.replacement&&<p>Replacement check {s.replacement.checkId} · Revision {s.replacement.source.revision} · <code>{s.replacement.source.sha256}</code> · Superseded {money(s.supersededCents)}</p>}
      {s.releases.map(v=><p key={v.id}>Release {v.releaseReference} · {v.releaseDate} · {money(v.amountCents)} · {v.sourceReference} · Revision {v.revision} · <code>{v.sha256}</code></p>)}
    </details>)}</section>;
}
function Funding({cash}){
  const origins={externally_recorded:'Verified external receipt',native_preparation:'RoofUs prepared receipt',needs_reconciliation:'Needs reconciliation'};
  return <section aria-label="Accounting evidence at cutoff"><h4>Accounting evidence at cutoff</h4>
    <p>Whole receipts may cover several jobs. The application figures show the portion applied to this job. Collection matches identify how those applications were used.</p>
    <Amounts labels={cashAmounts} values={cash}/>
    {cash.exceptions.length>0&&<section aria-label="Receipt reconciliation exceptions"><h5>Receipt reconciliation exceptions</h5><ul>{cash.exceptions.map((v,i)=><li key={i}>{v.reason} · {v.sourceReferences.join(', ')}</li>)}</ul></section>}
    {cash.receipts.map((r,i)=><details key={i}><summary>{origins[r.status]} · {r.receiptReference??r.receiptTrace??'Conflicting source references'}</summary>
      <p>{r.payerName} · {r.payerRole} · {r.receiptDate} · Trace {r.receiptTrace}</p><p>Receipt {money(r.receiptCents)} · Applied to this job {money(r.appliedToJobCents)}</p>
      <ul>{r.applications.map((a,j)=><li key={j}>{a.sourceSystem} · {a.accountReference} · Invoice {a.invoiceReference} · Application {a.applicationReference} · {a.applicationDate} · {money(a.appliedCents)}
        {r.status==='needs_reconciliation'&&<p>Source receipt {a.receiptReference} · {money(a.receiptCents)} · {a.receiptDate} · {a.payerName} · Trace {a.receiptTrace}</p>}
        <div>{a.source.kind==='external'?<>Verified external source {a.source.sourceId} · <code>{a.source.reviewSha256}</code></>:<>Accepted RoofUs application {a.source.applicationId} · Version {a.source.applicationVersionId}</>}</div></li>)}</ul></details>)}
    {cash.matches.map(m=><details key={m.event.id}><summary>{m.kind==='promise'?'Promise match':'Depreciation approval match'} · {m.applicationReference} · {money(m.amountCents)}</summary>
      <p>{m.sourceStatus==='externally_recorded'?'Verified external accounting application':'Accepted RoofUs accounting preparation'} · Receipt {m.receiptReference} · Invoice {m.invoiceReference}</p>
      <p>Collection record {m.targetId} · Match revision {m.event.revision} · <code>{m.event.sha256}</code></p></details>)}
  </section>;
}
function CaseSummary({row,ctx,api,job,onFailure}){
  const [show,setShow]=useState(false);
  return <article aria-label={'Handoff case '+row.title}><h5>{row.title}</h5><p>{kinds[row.kind]} · {row.status.replaceAll('_',' ')}{row.amountCents!==null&&<> · {money(row.amountCents)}</>}</p>
    <details><summary>Case evidence</summary><p>Case source revision {row.source.revision} · <code>{row.source.sha256}</code></p>
      {row.evidence.map(v=><div key={v.event.id}><p>{v.action.replaceAll('_',' ')} · {v.recordedAt}{v.actor?' · '+v.actor:''}</p>
        {v.sourceReference&&<p>Source {v.sourceReference}</p>}{v.evidence&&<EvidenceFacts {...{api,ctx,job}} evidence={v.evidence}/>}
        <p>Revision {v.event.revision} · <code>{v.event.sha256}</code></p></div>)}</details>
    <button className="text-button" type="button" onClick={()=>setShow(!show)}>{show?'Close current collection source':'Open current collection source'}</button>
    {show&&<DatedCollectionSource {...{api,ctx,job,row,onFailure}}/>}
  </article>;
}
function Panel({api,ctx,job,onFailure}){
  const path=jobHandoffPath(job),rights=jobHandoffGrants(ctx),action=useAmendmentAction({api,ctx,path,onFailure});
  const [date,setDate]=useState(promiseDay),[sections,setSections]=useState(rights),[preview,setPreview]=useState(null),[downloaded,setDownloaded]=useState(false);
  function reset(){setPreview(null);setDownloaded(false);}
  function change(k,value){reset();setSections(s=>({...s,[k]:value,...(k==='billing'&&!value?{cash:false}:{})}));}
  async function prepare(signal){
    reset();const q=handoffSelection(date,sections,ctx),r=await api.request(path+'?'+new URLSearchParams(q),{signal,timeoutMs:180000});
    if(typeof r?.canExport!=='boolean')throw Error('The collection handoff permissions could not be verified.');
    await verifyDatedHandoff(r.report,job,q,ctx);if(!signal.aborted)setPreview({...r,query:q});
  }
  async function download(signal){
    const auth=await api.request('/auth/session',{signal});
    if(!sameReviewScope(ctx,auth?.context)||!auth.csrfToken)throw Object.assign(Error('Reopen this job to verify collection export access.'),{status:403});
    let response;
    try{response=await api.request(path+'/export',{method:'POST',signal,rawResponse:true,timeoutMs:180000,headers:{'content-type':'application/json','x-csrf-token':auth.csrfToken},
      body:JSON.stringify({...preview.query,expectedSha256:preview.report.sha256})});}
    catch(e){if(e.status===409){reset();throw Error('The evidence changed. Prepare the dated collections handoff again before downloading.');}throw e;}
    const file=await verifiedHandoffFile(response,preview.report);
    if(!sameReviewScope(ctx,await api.session({signal})))throw Object.assign(Error('Reopen the job after the permission change.'),{status:403});
    if(signal.aborted)return;
    const url=URL.createObjectURL(file.blob),link=document.createElement('a');
    try{link.href=url;link.download='roofus-collections-handoff-'+date+'-'+file.id+'.json';document.body.appendChild(link);link.click();setDownloaded(true);}
    finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
  }
  const r=preview?.report;
  return <section className="card padded" aria-label="Dated collections handoff"><h3>Dated collections handoff</h3>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(prepare);}}><fieldset disabled={action.locked}><legend>Job collection evidence</legend>
      <label>Collection handoff date<input required type="date" max={promiseDay()} value={date} onChange={e=>{reset();setDate(e.target.value);}}/></label>
      {Object.entries(handoffSections).filter(([k])=>rights[k]).map(([k,label])=><label key={k}><input type="checkbox" disabled={k==='cash'&&!sections.billing} checked={sections[k]} onChange={e=>change(k,e.target.checked)}/>{label}</label>)}
    </fieldset><button className="button secondary" disabled={action.locked||!sections.billing&&!sections.claims}>Prepare dated collections handoff</button></form>
    {action.busy&&<p role="status">Verifying collection evidence…</p>}{action.error&&<p role="alert">{action.error}</p>}
    {r&&<section aria-label="Reviewed collections handoff"><h4>Reviewed collections handoff · {r.asOfDate}</h4>
      <p>{job.number} · {job.name} · Evidence recorded by the end of {r.asOfDate} in {r.timeZone}.</p>
      {r.observedFunds&&<section aria-label="Observed held funds"><h4>Observed held funds</h4><Amounts labels={heldAmounts} values={r.observedFunds}/><CheckSources sources={r.observedFundSources}/></section>}
      {r.cash&&<Funding cash={r.cash}/>}<h4>Collection cases at cutoff</h4>
      {r.cases.length?r.cases.map(row=><CaseSummary key={r.sha256+row.kind+row.recordId} {...{row,ctx,api,job,onFailure}}/>):<p>No collection cases for the selected date and sections.</p>}
      <p>Reviewed report SHA-256 <code>{r.sha256}</code></p>
      {preview.canExport&&ctx.grants.includes('claim-collections:export')&&<button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(download)}>Download reviewed collections handoff</button>}
      {downloaded&&<p role="status">Verified collections handoff downloaded.</p>}</section>}
  </section>;
}
export default function DatedCollectionsHandoff(props){
  const {ctx,job}=props,rights=jobHandoffGrants(ctx);
  if(!ctx.grants.includes('jobs:read')||!ctx.grants.includes('claim-collections:read')||!rights.claims&&!rights.billing)return null;
  return <Panel key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,job.id])} {...props}/>;
}
