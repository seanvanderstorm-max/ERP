import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {PriceSourceFacts,readPriceSource} from './PriceSourceFacts.jsx';
import {eventPin,same} from './lib/collection-applications.mjs';
import {validDueDate} from './lib/claim-worksheet-questions.mjs';
import {authenticJobBase} from './lib/wip-contract-facts.mjs';
import {authenticBridge,bridgePath} from './lib/wip-price-bridge.mjs';
import {effectivePriceReport,movementKinds,periodBasis} from './lib/wip-effective-prices.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

const shown=cents=>cents===null?'Undetermined':signedDollars(cents);
function Dates({source:s,side,open,disabled}){
  return !s?<span>No included signed change</span>:<><button type="button" className="text-button" disabled={disabled} onClick={()=>open(s)}>
    Open {side} signed source {s.reference}</button><p>Signed {s.signedDate} · Effective {s.effectiveDate}</p><p>Verified {s.verifiedAt}</p><p>{signedDollars(s.amountCents)}</p></>;
}
function Period({p,title,openSaved,openBase,disabled}){
  return <section aria-label={title}><h6>{title} · {p.cutoff}</h6><p>{periodBasis[p.basis]}</p>
    {p.base&&<><button type="button" className="text-button" disabled={disabled} onClick={()=>openBase(p)}>Open price basis contract {p.cutoff}</button>
      <p>{p.base.contractReference} · Signed {p.base.signedDate} · Base revision {p.base.revision}</p></>}
    <dl><dt>Opening contract price</dt><dd>{shown(p.openingCents)}</dd><dt>Signed change total</dt><dd>{shown(p.changeTotalCents)}</dd><dt>Closing contract price</dt><dd>{shown(p.closingCents)}</dd></dl>
    {p.saved?<><button className="text-button" type="button" disabled={disabled} onClick={()=>openSaved(p)}>Open saved price bridge {p.cutoff}</button>
      <p>Saved closing price {signedDollars(p.saved.closingCents)} · Edition {p.saved.revision} · Recorded {p.saved.createdAt} · <code>{p.saved.sha256}</code></p></>:<p>No saved price bridge for this date.</p>}
  </section>;
}
export default function WipPriceEffectiveDates({api,ctx,job,cutoff,onFailure,SavedBridge}){
  const path=bridgePath(job,cutoff)+'/effective-dates',action=useAmendmentAction({api,ctx,path,onFailure}),[from,setFrom]=useState(''),[view,setView]=useState(null),[selected,setSelected]=useState(null);
  async function compare(signal){
    if(!validDueDate(from)||from>=cutoff)throw Error('Choose an earlier date than the open WIP cutoff.');
    const r=await api.request(path+'?fromDate='+from,{signal});if(!await effectivePriceReport(r,job,from,cutoff))throw Error('The signed changes and price difference could not be verified for the selected cutoffs.');
    if(!signal.aborted){setView(r);setSelected(null);}
  }
  function openSigned(s){action.run(async signal=>{const facts=await readPriceSource(api,job,s,signal);if(!signal.aborted)setSelected({facts});});}
  function openSaved(p){action.run(async signal=>{
    const r=await api.request(p.saved.apiPath,{signal});
    if(r?.restricted===true){if(r.event!==null||!r.summary||!same(eventPin(r.summary),eventPin(p.saved))||r.summary.closingCents!==p.saved.closingCents)throw Error('The restricted bridge summary differs from this cutoff.');}
    else if(!await authenticBridge(r?.event,job,p.cutoff)||!same(eventPin(r.event),eventPin(p.saved))||r.event.data.closingCents!==p.saved.closingCents)throw Error('The saved bridge differs from this cutoff.');
    if(!signal.aborted)setSelected({saved:r,day:p.cutoff});
  });}
  function openBase(p){action.run(async signal=>{
    const r=await api.request(p.base.apiPath,{signal});if(!await authenticJobBase(r?.base,job)||r.base.status!=='verified'||!same(eventPin(r.base),eventPin(p.base))||r.base.originalAmountCents!==p.openingCents)throw Error('The signed contract differs from this cutoff.');
    if(!signal.aborted)setSelected({facts:{base:r.base}});
  });}
  const c=view?.comparison;
  return <section aria-label="Price changes between cutoffs"><h6>Price changes between cutoffs</h6>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(compare);}}><label>Earlier price cutoff<input required type="date" max={cutoff} value={from} disabled={action.locked}
      onChange={e=>{setFrom(e.target.value);setView(null);setSelected(null);}}/></label><button className="button secondary" disabled={action.locked}>Compare change effective dates</button></form>
    {action.error&&<p role="alert">{action.error}</p>}{view&&!c&&<p>{view.reason==='restricted_basis'?'Access to the private signed contract used at one of these cutoffs is required.':'Assign a policy and signed contract to the later cutoff before comparing dates.'}</p>}
    {c&&<><Period p={c.from} title="Earlier price basis" {...{openSaved,openBase}} disabled={action.locked}/><Period p={c.to} title="Later price basis" {...{openSaved,openBase}} disabled={action.locked}/>
      {(c.claimScope==='restricted'||c.jobScope==='restricted')&&<p>Some private or claim sources are outside the current review scope.</p>}
      <dl><dt>Opening contract price difference</dt><dd>{shown(c.openingDeltaCents)}</dd><dt>Signed change difference</dt><dd>{shown(c.changeDeltaCents)}</dd><dt>Closing price difference</dt><dd>{shown(c.closingDeltaCents)}</dd></dl>
      {c.movements.length?<table><caption>Customer-authorized changes by effective date</caption><thead><tr><th>Movement</th><th>{c.from.cutoff}</th><th>{c.to.cutoff}</th><th>Change in amount</th></tr></thead>
        <tbody>{c.movements.map(m=><tr key={m.key}><th scope="row">{movementKinds[m.kind]} · {m.after?.reference??m.before.reference}</th>
          <td><Dates source={m.before} side="earlier" open={openSigned} disabled={action.locked}/></td>
          <td><Dates source={m.after} side="later" open={openSigned} disabled={action.locked}/></td><td>{signedDollars(m.deltaCents)}</td></tr>)}</tbody></table>:<p>No qualifying signed changes in these two price bases.</p>}
      {c.conflicts.map((v,i)=><section key={i} aria-label={'Conflicting signed sources '+v.cutoff}><h6>Conflicting signed sources · {v.cutoff}</h6><p>{v.reason}</p>
        {(v.sources??[]).map(s=><button className="text-button" type="button" key={s.sha256} disabled={action.locked} onClick={()=>openSigned(s)}>Open conflicting source {s.reference}</button>)}</section>)}
      <p>Effective date comparison SHA-256 <code>{c.sha256}</code></p>
      {selected?.facts&&<PriceSourceFacts {...{api,ctx,job}} selected={selected.facts}/>}
      {selected?.saved&&<section aria-label="Saved bridge at compared cutoff">{selected.saved.event?<SavedBridge {...{api,ctx,job,onFailure}} event={selected.saved.event} cutoff={selected.day}/>:
        <p>Saved closing price {signedDollars(selected.saved.summary.closingCents)} · Access to the detailed sources is restricted.</p>}</section>}
    </>}</section>;
}
