import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {SignedContractFacts} from './JobSignedContract.jsx';
import {BillingEdition} from './WipBillingReconciliation.jsx';
import {validBillings} from './lib/wip-billing-reconciliation.mjs';
import {authenticJobBase} from './lib/wip-contract-facts.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {retainageTreatments,treatmentCommand,treatmentIssues,treatmentPath,validTreatment,validTreatmentView} from './lib/wip-customer-retainage-treatment.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {inputDollars} from './lib/wip-forecast.mjs';
function RetainageAmounts({a}){
  return <dl><dt>Gross billed</dt><dd>{signedDollars(a.grossBilledCents)}</dd><dt>Retainage already included</dt><dd>{signedDollars(a.retainedIncludedCents)}</dd>
    <dt>Billed excluding retainage</dt><dd>{signedDollars(a.billedExcludingRetainageCents)}</dd><dt>Additional retainage counted</dt><dd>{signedDollars(a.retainageAddedCents)}</dd>
    <dt>Difference from certificate</dt><dd>{a.certificateDifferenceCents===null?'No certificate entered':signedDollars(a.certificateDifferenceCents)}</dd></dl>;
}
export function RetainageTreatmentEdition({api,ctx,job,cutoff,onFailure,event:e}){
  const path=treatmentPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[source,setSource]=useState(null);
  async function open(s,k){const pin=e[k],v=await api.request(pin.apiPath,{signal:s}),out=k==='base'?v.base:v.event;
    if(!(k==='base'?await authenticJobBase(out,job)&&out.status==='verified':await validBillings(out,job,cutoff)&&out.totals.grossBilledCents===e.amounts.grossBilledCents&&out.totals.retainedIncludedCents===e.amounts.retainedIncludedCents)||!same(eventPin(pin),eventPin(out)))throw Error('The retained contract or billing source could not be verified.');
    if(!s.aborted)setSource({k,out});}
  return <article aria-label={'Retainage treatment edition '+e.revision}><h6>Retainage treatment edition {e.revision}</h6><p>{retainageTreatments[e.treatment]} · {e.locator}</p>
    <blockquote style={{whiteSpace:'pre-wrap'}}>{e.wording}</blockquote><RetainageAmounts a={e.amounts}/>
    {e.certificate&&<section aria-label="Retainage certificate"><p>{e.certificate.reference} · {e.certificate.date} · Held {signedDollars(e.certificate.heldCents)}</p><SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.certificate.evidence} downloadLabel="Download retainage certificate"/></section>}
    {e.exceptions.length>0&&<ul aria-label="Retainage exceptions">{e.exceptions.map(code=><li key={code}>{treatmentIssues[code]}</li>)}</ul>}{e.reason&&<p>{e.reason}</p>}
    <p>Recorded by {e.actor} · {e.createdAt} · <code>{e.sha256}</code></p>
    <button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'billing'))}>Open retainage billing source</button>
    <button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,'base'))}>Open retainage contract source</button>
    {op.error&&<p role="alert">{op.error}</p>}{source?.k==='base'&&<SignedContractFacts {...{api,ctx}} base={source.out} cited/>}{source?.k==='billing'&&<BillingEdition {...{api,ctx,job,cutoff,onFailure}} event={source.out}/>}</article>;
}
function draft(e){const c=e?.certificate;return {treatment:e?.treatment??'',locator:e?.locator??'',wording:e?.wording??'',reason:'',compare:!!c,reference:c?.reference??'',date:c?.date??'',held:inputDollars(c?.heldCents),evidence:c?.evidence??{kind:'external_reference',reference:'',sha256:''}};}
export default function WipCustomerRetainageTreatment({api,ctx,job,cutoff,onFailure}){
  const path=treatmentPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[d,setDraft]=useState(()=>draft(null)),[n,setN]=useState('1'),[historical,setHistorical]=useState(null);
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  async function load(s){const v=await api.request(path,{signal:s});if(!await validTreatmentView(v,job,cutoff))throw Error('The signed contract, included retainage and original billing edition could not be verified.');
    if(!s.aborted){setR(v);setDraft(draft(v.latest));setN(String(v.revision||1));setHistorical(null);}}
  function save(evt){evt.preventDefault();op.commit(()=>treatmentCommand(r,d),(v,c)=>{const e=v.event;return validPin(e)&&e.jobId===job.id&&e.cutoff===cutoff&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&
    e.base?.sha256===c.baseSha256&&e.billing?.sha256===c.billingSha256&&e.treatment===c.treatment&&e.locator===c.locator&&e.wording===c.wording&&same(e.certificate,c.certificate);},(_,s)=>load(s),load);}
  async function history(s){const v=await api.request(path+'/revisions/'+Number(n),{signal:s});if(!await validTreatment(v.event,job,cutoff)||v.event.revision!==Number(n))throw Error('The original retainage treatment edition could not be verified.');if(!s.aborted)setHistorical(v.event);}
  return <section aria-label="Customer retainage treatment"><h6>Customer retainage treatment</h6><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(load)}>{r?'Refresh customer retainage treatment':'Open customer retainage treatment'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<>{(!r.billing||!r.base)&&<p>A saved billing reconciliation and a verified signed contract are required.</p>}
      {r.billing&&r.totals&&<p>Billing edition {r.billing.revision} · Gross {signedDollars(r.totals.grossBilledCents)} · Retainage included {signedDollars(r.totals.retainedIncludedCents)}</p>}
      {r.base&&<p>{r.base.contractReference} · Signed {r.base.signedDate} · Contract edition {r.base.revision}</p>}
      {r.latest&&!r.sourceCurrent&&<p>The signed contract or billing edition has changed. Review the original treatment before saving a successor.</p>}
      {r.canSave&&<form className="protected-form" onSubmit={save}><fieldset disabled={op.locked}><legend>Document signed retainage terms</legend>
        <label>Contract retainage treatment<select aria-label="Contract retainage treatment" required value={d.treatment} onChange={e=>set('treatment',e.target.value)}><option value="">Select treatment</option>{Object.entries(retainageTreatments).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
        <label>Retainage clause location<input maxLength={200} required value={d.locator} onChange={e=>set('locator',e.target.value)}/></label>
        <label>Retainage contract wording<textarea maxLength={4000} required value={d.wording} onChange={e=>set('wording',e.target.value)}/></label>
        <label><input type="checkbox" checked={d.compare} onChange={e=>set('compare',e.target.checked)}/>Compare a dated retainage certificate</label>
        {d.compare&&<><label>Retainage certificate reference<input required maxLength={200} value={d.reference} onChange={e=>set('reference',e.target.value)}/></label>
          <label>Retainage certificate date<input required type="date" max={cutoff} value={d.date} onChange={e=>set('date',e.target.value)}/></label>
          <label>Certificate held amount<input required inputMode="decimal" value={d.held} onChange={e=>set('held',e.target.value)}/></label><SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Retainage certificate evidence"/></>}
        {r.revision>0&&<label>Retainage treatment revision reason<input required maxLength={500} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>}</fieldset>
        <button className="button primary" disabled={op.busy}>Save customer retainage treatment</button></form>}
      {r.latestRestricted&&<p>Additional access is required to inspect the original contract or certificate.</p>}
      {r.latest&&<RetainageTreatmentEdition {...{api,ctx,job,cutoff,onFailure}} event={r.latest}/>}
      {r.revision>0&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();op.run(history);}}><label>Retainage treatment edition<input required type="number" min={1} max={r.revision} value={n} onChange={e=>setN(e.target.value)}/></label><button className="text-button" disabled={op.locked}>Open historical retainage treatment</button></form>}
      {historical&&<section aria-label="Historical customer retainage treatment"><RetainageTreatmentEdition {...{api,ctx,job,cutoff,onFailure}} event={historical}/></section>}</>}</section>;
}
