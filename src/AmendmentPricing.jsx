import React,{useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {blankPriceLine,priceKinds,priceRequest,priceSourceKey,pricingLockMessage,savedPriceDraft,validPricing,validPricingReport} from './lib/amendment-pricing.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
export function AcceptedCounterFacts({counter}){
  return <section aria-label="Accepted customer counter terms"><h6>Accepted customer counter terms</h6>
    <p>{counter.counterTerms}</p><p>Proposed net change {counter.proposedNetCents===null?'Not stated':signedDollars(counter.proposedNetCents)}</p>
    <p>Counteroffer revision {counter.counteroffer.revision} · Acceptance revision {counter.decisionRevision}</p></section>;
}

export function PriceBreakdown({pricing}){
  return <><div className="bulk-preview-scroll"><table><caption>Amendment price breakdown</caption>
    <thead><tr><th scope="col">Price item</th><th scope="col">Kind</th><th scope="col">Amount</th><th scope="col">Linked source</th></tr></thead>
    <tbody>{pricing.items.map(l=><tr key={l.code}><th scope="row">{l.code} · {l.label}</th><td>{priceKinds[l.kind]}</td><td>{signedDollars(l.amountCents)}</td>
      <td>{l.sourceAllocation?scopeLineLabel(l.sourceAllocation)+' · '+signedDollars(l.sourceAllocation.amountCents):'Unlinked'}</td></tr>)}</tbody>
    <tfoot>{[['Additions','additionsCents'],['Deductions','deductionsCents'],['Quoted alternates','alternatesCents'],['Net change','netChangeCents']].map(([label,k])=>
      <tr key={k}><th scope="row" colSpan={2}>{label}</th><td colSpan={2}>{signedDollars(pricing.totals[k])}</td></tr>)}</tfoot>
  </table></div><p>Pricing note · {pricing.note}</p></>;
}
export default function AmendmentPricing({api,ctx,amendment,path,write,validEvent,onChanged,onFailure}){
  const [report,setReport]=useState(null),[draft,setDraft]=useState(null);
  const endpoint=path+'/pricing',flow=useAmendmentAction({api,ctx,path:endpoint,onFailure});
  async function load(signal){
    const r=await api.request(endpoint,{signal});
    if(!validPricingReport(r))throw Error('The amendment prices or submitted source amounts could not be verified.');
    if(!signal.aborted)setReport(r);
  }
  function change(index,updates){setDraft(d=>({...d,items:d.items.map((l,i)=>i===index?{...l,...updates}:l)}));}
  function save(){
    flow.commit(()=>priceRequest(report,draft),r=>validEvent(r?.event)&&r.event.amendmentId===amendment.amendmentId&&
      r.event.revision===draft.revision+1&&validPricing(r.event.pricing),async(r,signal)=>{
        setDraft(null);onChanged(r.event);await load(signal);
      },load);
  }
  const stale=draft&&draft.basis!==report?.sha256,canPrice=write&&report?.editable!==false;
  return <section aria-label="Amendment pricing"><h5>Amendment pricing</h5>
    <button type="button" className="button secondary" disabled={flow.locked} onClick={()=>flow.run(load)}>{report?'Refresh amendment pricing':'Open amendment pricing'}</button>
    {flow.busy&&<p role="status">Checking amendment prices…</p>}{flow.error&&<p role="alert">{flow.error}</p>}
    {report&&<>
      {report.pricing?<PriceBreakdown pricing={report.pricing}/>:<p>No prices have been recorded for this amendment.</p>}
      {report.editable===false&&<p>{pricingLockMessage(report)}</p>}
      {canPrice&&!draft&&<button type="button" disabled={flow.locked} className="button secondary"
        onClick={()=>setDraft({...savedPriceDraft(report),basis:report.sha256,revision:report.revision})}>{report.pricing?'Revise amendment pricing':'Prepare amendment pricing'}</button>}
      {draft&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save();}}><fieldset disabled={flow.locked||stale||!canPrice}>
        <legend>Amendment price items</legend>
        {report.acceptedCounter&&<><label><input type="checkbox" checked={Boolean(draft.useCounter)}
          onChange={e=>setDraft({...draft,useCounter:e.target.checked,counterSha256:report.acceptedCounter.decisionSha256})}/> Use accepted counter terms</label>
          <AcceptedCounterFacts counter={report.acceptedCounter}/></>}
        {draft.items.map((l,i)=>{
          const source=report.candidates.find(s=>priceSourceKey(s)===l.sourceKey);
          return <fieldset key={l.key}><legend>{priceKinds[l.kind]} {i+1}</legend>
            <label>Price kind<select aria-label={'Price kind '+(i+1)} value={l.kind} onChange={e=>change(i,{kind:e.target.value,sourceKey:'',allocated:''})}>
              {Object.entries(priceKinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
            <label>Price code<input required maxLength={40} aria-label={'Price code '+(i+1)} value={l.code} onChange={e=>change(i,{code:e.target.value})}/></label>
            <label>Price description<input required maxLength={200} aria-label={'Price description '+(i+1)} value={l.label} onChange={e=>change(i,{label:e.target.value})}/></label>
            <label>Price amount<input required inputMode="decimal" aria-label={'Price amount '+(i+1)} value={l.amount} onChange={e=>change(i,{amount:e.target.value})}/></label>
            {l.kind==='addition'&&<label>Source line<select aria-label={'Source line '+(i+1)} value={l.sourceKey} onChange={e=>change(i,{sourceKey:e.target.value,allocated:''})}>
              <option value="">Unlinked addition</option>{report.candidates.map(s=><option key={priceSourceKey(s)} value={priceSourceKey(s)}>
                {scopeLineLabel(s)} · {s.description} · Available {signedDollars(s.availableCents)}</option>)}</select></label>}
            {source&&<><p>Submitted {signedDollars(source.sourceCents)} · Committed elsewhere {signedDollars(source.committedElsewhereCents)} · Available {signedDollars(source.availableCents)}</p>
              <label>Source allocation<input required inputMode="decimal" aria-label={'Source allocation '+(i+1)} value={l.allocated} onChange={e=>change(i,{allocated:e.target.value})}/></label></>}
            <button type="button" className="text-button" aria-label={'Remove price line '+(i+1)} onClick={()=>setDraft(d=>({...d,items:d.items.filter(row=>row.key!==l.key)}))}>Remove price line</button>
          </fieldset>;
        })}
        {Object.keys(priceKinds).map(k=><button type="button" className="button secondary" key={k}
          onClick={()=>setDraft(d=>({...d,items:[...d.items,blankPriceLine(k)]}))}>Add {k}</button>)}
        <p>Net change equals additions less deductions. Quoted alternates are shown separately.</p>
        <label>Pricing note<input required maxLength={500} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
        <button className="button primary">Save amendment pricing</button>
      </fieldset>
      {stale&&<p>The reviewed pricing changed. Cancel this entry and reopen the current prices.</p>}
      {!flow.uncertain&&<button type="button" disabled={flow.busy} className="text-button" onClick={()=>setDraft(null)}>Cancel price entry</button>}
      {flow.uncertain&&<button type="button" disabled={flow.busy} className="button secondary" onClick={save}>Retry exact pricing save</button>}
      </form>}
    </>}
  </section>;
}
