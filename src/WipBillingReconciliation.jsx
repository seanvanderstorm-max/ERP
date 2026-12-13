import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import WipBillingSources,{BillingFacts,openBillingEdition} from './WipBillingSources.jsx';
import {billingAmounts,billingKinds,billingLabel,billingsPath,saveBillings,validBillingGroup,validBillings,validBillingTotals} from './lib/wip-billing-reconciliation.mjs';
import {digest,eventPin,same,uid,validPin} from './lib/collection-applications.mjs';
import {marginHead} from './lib/wip-margin-movement.mjs';
import {signedCents} from './lib/wip-price-bridge.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import WipCustomerRetainageTreatment from './WipCustomerRetainageTreatment.jsx';
export function BillingTotals({totals}){
  return <dl>{Object.entries(billingAmounts).map(([k,l])=><React.Fragment key={k}><dt>{l}</dt><dd>{signedDollars(totals[k])}</dd></React.Fragment>)}</dl>;
}
function BillingRows({api,ctx,job,cutoff,onFailure,items}){
  const path=billingsPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[source,setSource]=useState(null);
  async function open(s,v){const e=await openBillingEdition(api,job,v,s);if(e.status!=='verified'||!same(eventPin(e),eventPin(v))||
    ['grossCents','retainedCents','taxCents','documentKey','billingDate','kind','reference','lineReference'].some(k=>v[k]!==e.data[k]))throw Error('The verified line differs from this billing edition.');
    if(!s.aborted)setSource(e);}
  return <><table><caption>Verified billing sources</caption><thead><tr><th>Document and line</th><th>Type</th><th>Gross</th><th>Retainage included</th><th>Tax</th></tr></thead>
    <tbody>{items.map(g=><tr key={g.key}><th scope="row">{g.status==='conflict'&&<p>Source conflict · {g.reason}</p>}{g.reports.map(v=><div key={v.id}><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,v))}>Open billed line {billingLabel(v)}</button> · {v.sourceSystem} · {v.billingDate}{g.reports.length>1&&' · '+signedDollars(v.grossCents)}</div>)}</th>
      {g.source?<><td>{billingKinds[g.source.kind]}</td><td>{signedDollars(g.source.grossCents)}</td><td>{signedDollars(g.source.retainedCents)}</td><td>{signedDollars(g.source.taxCents)}</td></>:<td colSpan={4}>Resolve the reported amounts before including this line.</td>}</tr>)}</tbody></table>
    {op.error&&<p role="alert">{op.error}</p>}{source&&<BillingFacts {...{api,ctx,job,onFailure}} event={source}/>}</>;
}
export function BillingEdition({api,ctx,job,cutoff,onFailure,event:e}){
  return <article aria-label={'Saved billing reconciliation '+e.revision}><h6>Billing reconciliation edition {e.revision}</h6><p>{e.sourceReference} · {e.actor} · {e.createdAt}</p>
    {e.reason&&<p>{e.reason}</p>}<BillingTotals totals={e.totals}/><BillingRows {...{api,ctx,job,cutoff,onFailure}} items={e.items}/>
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.evidence} downloadLabel="Download billing cutoff evidence"/><p>Billing SHA-256 <code>{e.sha256}</code></p></article>;
}
function SourcePages({api,ctx,job,cutoff,onFailure}){
  const path=billingsPath(job,cutoff)+'/sources',op=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null);
  async function load(s,after){const q=new URLSearchParams({limit:'25'});if(after)q.set('afterKey',after);const v=await api.request(path+'?'+q,{signal:s});let key=after;
    if(!Array.isArray(v.items)||!v.items.every(g=>{if(!validBillingGroup(g,job,cutoff)||key&&g.key<=key)return false;key=g.key;return true;})||v.nextAfterKey!==null&&(!v.items.length||v.nextAfterKey!==key))throw Error('The billing source page could not be verified.');
    if(!s.aborted)setPage(p=>({...v,items:[...(after?p.items:[]),...v.items]}));}
  return <section aria-label="Current billed lines"><button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>load(s,null))}>{page?'Refresh billed lines':'Browse billed lines'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{page&&<><BillingRows {...{api,ctx,job,cutoff,onFailure}} items={page.items}/>{page.nextAfterKey&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>load(s,page.nextAfterKey))}>Load more billed lines</button>}</>}</section>;
}
function NativeBillings({api,ctx,job,cutoff,onFailure}){
  const path=billingsPath(job,cutoff)+'/native-context',op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[record,setRecord]=useState(null);
  function validRow(row,shadow){
    const base='/v1/jobs/'+job.id+'/wip-workpaper/native-billing-lines/';
    return row?.jobId===job.id&&row.customerId===job.customerId&&uid(row.versionId)&&digest(row.sha256)&&row.eligibleForGrossBilling===false&&row.accountingDate<=cutoff&&
      signedCents(row.grossCents)&&signedCents(row.taxCents)&&(row.retainedCents===null||signedCents(row.retainedCents))&&
      row.apiPath===base+(shadow?'shadow/'+row.journalId:'preparations/'+row.versionId);
  }
  async function load(s){const v=await api.request(path,{signal:s});if(!Array.isArray(v?.preparations)||!Array.isArray(v.shadowEvents)||!v.preparations.every(x=>validRow(x,false))||!v.shadowEvents.every(x=>validRow(x,true)))throw Error('Native billing preparation evidence could not be verified.');
    if(!s.aborted){setR(v);setRecord(null);}}
  async function open(s,v){const out=await api.request(v.apiPath,{signal:s}),exact=out?.lines?.find(l=>l.lineKey===v.lineKey);if(!exact||!same(exact,v))throw Error('The original preparation or shadow posting differs from its source.');if(!s.aborted)setRecord(exact);}
  return <section aria-label="RoofUs billing preparation evidence"><button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(load)}>Open RoofUs billing preparations</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<><p>These sources show preparation activity. Verified external billings supply the gross billed total.</p>
      {[['preparations','Accepted preparations',r.scope],['shadowEvents','Shadow postings and reversals',r.shadowScope]].map(([k,l,scope])=><section key={k} aria-label={l}><h6>{l}</h6>{scope==='restricted'?<p>Additional access is required.</p>:r[k].length===0?<p>No entries at this cutoff.</p>:<ul>{r[k].map(v=><li key={(v.journalId??v.versionId)+v.lineKey}>
        <button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,v))}>Open {v.reference} · {v.lineKey}</button> · {v.journalKind??v.sourceKind} · {signedDollars(v.grossCents)} · Tax {signedDollars(v.taxCents)}</li>)}</ul>}</section>)}
      {record&&<article aria-label="Original billing preparation"><p>{record.reference} · {record.lineKey} · {record.accountingDate} · {record.provenance}</p>
        <p>Gross {signedDollars(record.grossCents)} · Tax {signedDollars(record.taxCents)} · Retainage {record.retainedCents===null?'Unstated':signedDollars(record.retainedCents)}</p>
        {record.targetJournalId&&<p>Original shadow entry {record.targetJournalId}</p>}{record.originalInvoice&&<p>Original invoice {record.originalInvoice.id} · Version {record.originalInvoice.versionId}</p>}
        {ctx.grants.includes('documents:read')&&record.documents?.map(v=><SignedEvidenceSource key={v.versionId} {...{api,ctx}} jobId={job.id} link={{...v,kind:'job_document'}} downloadLabel="Download billing preparation document"/>)}
        <p>Source SHA-256 <code>{record.sha256}</code></p></article>}</>}</section>;
}
const blank=()=>({reference:'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
export default function WipBillingReconciliation({api,ctx,job,cutoff,onFailure}){
  const path=billingsPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[d,setDraft]=useState(blank),[n,setN]=useState('1'),[old,setOld]=useState(null);
  async function load(s){const v=await api.request(path,{signal:s});if(!marginHead(v,job,cutoff)||!digest(v.preview?.sha256)||typeof v.preview.complete!=='boolean'||
    (v.preview.complete?!validBillingTotals(v.preview.totals):v.preview.totals!==null||v.canSave)||typeof v.canSave!=='boolean'||
    v.latest&&!await validBillings(v.latest,job,cutoff)||v.latestSummary&&!validBillingTotals(v.latestSummary.totals))throw Error('The billing figures and retained issued lines could not be verified.');
    if(!s.aborted){setR(v);setDraft(blank());setN(String(v.revision||1));setOld(null);}}
  async function history(s){const rev=Number(n),v=await api.request(path+'/revisions/'+rev,{signal:s});
    if(v.restricted?v.event!==null||v.summary&&(!validPin(v.summary)||v.summary.revision!==rev||!validBillingTotals(v.summary.totals)):!await validBillings(v.event,job,cutoff)||v.event.revision!==rev)throw Error('The saved billing edition could not be verified.');
    if(!s.aborted)setOld(v);}
  function submit(evt){evt.preventDefault();op.commit(()=>saveBillings(r,d),(v,c)=>{const e=v.event;return validPin(e)&&e.cutoff===cutoff&&e.jobId===job.id&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.previewSha256===c.previewSha256&&e.sourceReference===c.sourceReference&&same(e.evidence,c.evidence);},(_,s)=>load(s),load);}
  return <section aria-label="Billing reconciliation"><h5>Billing reconciliation</h5><button className="button secondary" type="button" disabled={op.locked} onClick={()=>op.run(load)}>{r?'Refresh billing reconciliation':'Open billing reconciliation'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<><WipBillingSources {...{api,ctx,job,onFailure}}/><section aria-label="Current billing reconciliation"><h6>Current billing reconciliation</h6>
      {r.preview.totals?<BillingTotals totals={r.preview.totals}/>:<p>Current gross billings are unavailable until all required source lines can be reconciled.</p>}{r.preview.conflicts&&<p>Conflicting original lines require correction before a cutoff edition can be saved.</p>}
      {r.preview.scope?.external==='restricted'&&<p>Private billing sources require additional document access.</p>}<SourcePages key={r.preview.sha256} {...{api,ctx,job,cutoff,onFailure}}/></section>
      <NativeBillings {...{api,ctx,job,cutoff,onFailure}}/><WipCustomerRetainageTreatment {...{api,ctx,job,cutoff,onFailure}}/>{r.canSave&&<form className="protected-form" onSubmit={submit}><fieldset disabled={op.locked}><legend>Save verified cutoff figures</legend>
        <label>Billing cutoff reference<input required maxLength={200} value={d.reference} onChange={e=>setDraft(v=>({...v,reference:e.target.value}))}/></label>
        <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Billing cutoff evidence"/>{r.revision>0&&<label>Billing reconciliation revision reason<input required maxLength={500} value={d.reason} onChange={e=>setDraft(v=>({...v,reason:e.target.value}))}/></label>}
      </fieldset><button className="button primary" disabled={op.busy}>Save billing reconciliation</button></form>}
      {r.latest&&<BillingEdition {...{api,ctx,job,cutoff,onFailure}} event={r.latest}/>}
      {r.latestRestricted&&<p>Additional access is required to open the saved billing source details.</p>}{r.latestRestricted&&r.latestSummary&&<BillingTotals totals={r.latestSummary.totals}/>}
      {r.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();op.run(history);}}><label>Billing reconciliation edition<input type="number" required min={1} max={r.revision} value={n} onChange={e=>setN(e.target.value)}/></label><button className="text-button" disabled={op.locked}>Open historical billings</button></form>}
      {old&&<section aria-label="Historical billing reconciliation">{old.event?<BillingEdition {...{api,ctx,job,cutoff,onFailure}} event={old.event}/>:<><p>Additional access is required for the original billing sources.</p>{old.summary&&<BillingTotals totals={old.summary.totals}/>}</>}</section>}</>}</section>;
}
