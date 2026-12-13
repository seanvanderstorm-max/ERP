import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import WipCommitments,{CommitmentFacts} from './WipCommitments.jsx';
import {CostClassFacts} from './WipCostClassification.jsx';
import {SignedEvidenceSource} from './AmendmentBase.jsx';
import {commitmentTypes,forecastAmounts,forecastCommand,forecastDraft,forecastPath,inputDollars,overlapAmounts,validCommitment,validCommitmentGroup,validForecast,validForecastAmounts,validForecastView} from './lib/wip-forecast.mjs';
import {verifiedClass,classPath} from './lib/wip-cost-classification.mjs';
import {verifiedAdjustment,adjustmentsPath} from './lib/wip-cost-adjustments.mjs';
import {costCategories,costLabel} from './lib/wip-cost-inventory.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {handoffReportHash} from './lib/retained-report-hash.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import WipForecastComparison from './WipForecastComparison.jsx';
import WipForecastCostBasis from './WipForecastCostBasis.jsx';

export function CommitmentGroups({api,ctx,job,cutoff,groups,onFailure}){
  const path=forecastPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[evidence,setEvidence]=useState(null);
  async function open(s,signal){
    const r=await api.request(s.apiPath,{signal});if(s.sourceKind==='external_commitment'){
      const e=r?.event;if(!await validCommitment(e,job)||e.status!=='verified'||!same(eventPin(e),eventPin(s))||e.sourceId!==s.sourceId||
        ['vendorName','reference','lineReference','committedCents','remainingCents','commitmentDate','asOfDate','kind','category'].some(k=>s[k]!==e.data[k]))throw Error('The verified commitment differs from the forecast evidence.');
      if(!signal.aborted)setEvidence({event:e});return;
    }
    if(!same(r?.source,s)||!Array.isArray(r.evidence?.eventHistory))throw Error('The original purchase issue could not be verified.');
    const {sha256,...data}=s;if(await handoffReportHash({data,evidence:r.evidence})!==sha256)throw Error('The purchase issue differs from its retained source.');
    if(!signal.aborted)setEvidence(r);
  }
  return <><ul>{groups.map(g=><li key={g.key}>{g.status==='conflict'&&<p>Commitment amounts or identifying facts disagree. Review the original reports.</p>}
    {g.reports.map(s=><div key={s.apiPath}><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(sig=>open(s,sig))}>Open forecast commitment {costLabel(s)}</button>
      {' · '}{s.vendorName} · {s.sourceSystem} · {s.eligibleForForecast?commitmentTypes[s.kind]:'Simulated supplier issue'} · Original {signedDollars(s.committedCents)}{' · '}
      {s.remainingCents===null?'Remaining amount unconfirmed':('Remaining '+signedDollars(s.remainingCents)+' as of '+s.asOfDate)}</div>)}</li>)}</ul>
    {action.error&&<p role="alert">{action.error}</p>}{evidence?.event&&<CommitmentFacts {...{api,ctx,job}} event={evidence.event}/>}
    {evidence?.source&&<section aria-label="Original purchase issue"><h6>{evidence.evidence.orderTitle} · {costLabel(evidence.source)}</h6><p>{evidence.source.remainingReason}</p>
      <p>{evidence.source.vendorName} · {evidence.source.status} · {signedDollars(evidence.source.committedCents)} · {evidence.evidence.quantity} {evidence.evidence.unit}</p>
      <dl><dt>Original order subtotal</dt><dd>{signedDollars(evidence.evidence.orderSubtotalCents)}</dd><dt>Order tax</dt><dd>{signedDollars(evidence.evidence.orderTaxCents)}</dd>
        <dt>Order charges</dt><dd>{signedDollars(evidence.evidence.orderChargeCents)}</dd><dt>Original order total</dt><dd>{signedDollars(evidence.evidence.orderTotalCents)}</dd></dl>
      <p>Source edition {evidence.source.revision} · <code>{evidence.source.sha256}</code></p>
      <ol>{evidence.evidence.eventHistory.map(e=><li key={e.id}>{e.action} · {e.status} · {e.occurredAt}</li>)}</ol></section>}</>;
}
function Available({api,ctx,job,cutoff,onFailure,onInclude,selected}){
  const path=forecastPath(job,cutoff)+'/commitments',action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null);
  async function load(signal,more){const after=more?page.nextAfterKey:null,q=new URLSearchParams({limit:'25'});if(after)q.set('afterKey',after);
    const r=await api.request(path+'?'+q,{signal});if(!Array.isArray(r?.items)||!r.items.every(g=>validCommitmentGroup(g,job,cutoff)))throw Error('The forecast commitment sources could not be verified.');
    let last=after;for(const g of r.items){if(last&&last>=g.key)throw Error('The commitment page changed. Refresh the sources.');last=g.key;}
    if(r.nextAfterKey!==null&&(!r.items.length||r.nextAfterKey!==last))throw Error('The next forecast commitment page could not be verified.');
    if(!signal.aborted)setPage(prev=>({...r,items:[...(more?prev.items:[]),...r.items]}));}
  return <section aria-label={onInclude?'Available overlap sources':'Commitments through cutoff'}><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>load(s,false))}>{onInclude?(page?'Refresh commitments for overlap':'Browse commitments for overlap'):(page?'Refresh forecast commitments':'Browse forecast commitments')}</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<>{Object.values(page.scope).includes('restricted')&&<p>Additional source permissions are required to see all commitment records.</p>}
      {page.items.length?<CommitmentGroups {...{api,ctx,job,cutoff,onFailure}} groups={page.items}/>:<p>No visible commitment sources through this cutoff.</p>}
      {onInclude&&<ul>{page.items.filter(g=>g.status==='available'&&g.source.remainingCents!=='0').map(g=>{const prior=selected.find(o=>o.key===g.key),current=prior?.source.sha256===g.source.sha256;return <li key={g.key}>
        <button type="button" className="text-button" disabled={current} onClick={()=>onInclude(g)}>{prior&&!current?'Use revised overlap source ':'Include overlap '}{costLabel(g.source)}</button> · {g.source.vendorName} · {signedDollars(g.source.remainingCents)}</li>;})}</ul>}
      {page.nextAfterKey&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>load(s,true))}>Load more forecast commitments</button>}</>}</section>;
}
export function ForecastTotals({totals}){return <dl>{Object.entries({...forecastAmounts,...overlapAmounts}).filter(([k])=>totals[k]!==undefined).map(([k,l])=><React.Fragment key={k}><dt>{l}</dt><dd>{signedDollars(totals[k])}</dd></React.Fragment>)}</dl>;}
export function ForecastFacts({api,ctx,job,cutoff,onFailure,event:e}){
  const action=useAmendmentAction({api,ctx,path:forecastPath(job,cutoff)+'/'+e.revision,onFailure}),[proof,setProof]=useState(null);
  async function open(signal,kind){const pin=e[kind],path=kind==='classification'?classPath(job,cutoff):adjustmentsPath(job,cutoff),v=await api.request(path+'/revisions/'+pin.revision,{signal});
    if(!(kind==='classification'?await verifiedClass(v?.event,job,cutoff):await verifiedAdjustment(v?.event,job,cutoff))||!same(eventPin(v.event),eventPin(pin)))throw Error('The exact cost basis for this forecast could not be verified.');
    if(!signal.aborted)setProof({[kind]:v.event});}
  return <section aria-label={'Saved cost forecast edition '+e.revision}><h6>Saved cost forecast edition {e.revision}</h6><ForecastTotals totals={e.totals}/>
    <WipForecastCostBasis key={e.sha256} {...{api,ctx,job,cutoff,onFailure}} forecast={e}/>
    <table><caption>Forecast by cost category</caption><thead><tr><th>Category</th><th>Actual</th><th>Open commitment</th><th>Remaining estimate</th>{e.overlaps&&<th>Overlap removed</th>}<th>Cost to complete</th><th>Final cost</th><th>Basis</th></tr></thead>
      <tbody>{e.categories.map(c=><tr key={c.category}><th scope="row">{costCategories[c.category]}</th>{[['actualCents','eligibleActualCents'],['commitmentCents','eligibleCommitmentCents'],['remainingEstimateCents','eligibleRemainingEstimateCents'],
        ...(e.overlaps?[['overlapCents','eligibleOverlapCents']]:[]),['toCompleteCents','eligibleToCompleteCents'],['forecastCents','eligibleForecastCents']].map(([gross,eligible])=><td key={gross}>{signedDollars(c[gross])}<div>Eligible {signedDollars(c[eligible])}</div></td>)}<td style={{whiteSpace:'pre-wrap'}}>{c.basis}</td></tr>)}</tbody></table>
    {e.overlaps&&<section aria-label="Saved forecast overlaps"><h6>Saved forecast overlaps</h6>{e.overlaps.length?<ul>{e.overlaps.map(o=><li key={o.key}>{costLabel(o.source)} · {o.source.vendorName} · {costCategories[o.category]} ·
      {' '}{signedDollars(o.amountCents)} removed · Eligible {signedDollars(o.eligibleAmountCents)} · {o.basis} · Source edition {o.source.revision} <code>{o.sourceSha256}</code></li>)}</ul>:<p>No overlaps recorded in this edition.</p>}</section>}
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'classification'))}>Open forecast cost classification</button>
    {e.adjustment&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'adjustment'))}>Open forecast cost adjustment</button>}
    {e.commitments.length>0&&<CommitmentGroups {...{api,ctx,job,cutoff,onFailure}} groups={e.commitments}/>}
    {e.scope?.external==='restricted'&&<p>This edition uses the commitment sources visible to its preparer.</p>}{e.reason&&<p>Forecast revision reason · {e.reason}</p>}
    <p>Prepared by {e.actor} · {e.createdAt} · <code>{e.sha256}</code></p>{action.error&&<p role="alert">{action.error}</p>}
    {proof?.classification&&<CostClassFacts {...{api,ctx,job,cutoff,onFailure}} event={proof.classification}/>}
    {proof?.adjustment&&<section aria-label="Adjustment used for forecast"><p>Adjustment {proof.adjustment.revision} · {proof.adjustment.adjustmentDate} · {proof.adjustment.reason}</p>
      <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={proof.adjustment.evidence} downloadLabel="Download forecast adjustment evidence"/><code>{proof.adjustment.sha256}</code></section>}</section>;
}
function Editor({api,ctx,job,cutoff,onFailure,r,reload}){
  const path=forecastPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[d,setD]=useState(()=>forecastDraft(r)),[reason,setReason]=useState('');
  const [overlaps,setOverlaps]=useState(()=>r.latest?.overlaps?.map(o=>({key:o.key,source:o.source,amount:inputDollars(o.amountCents),eligible:inputDollars(o.eligibleAmountCents),basis:o.basis})));
  const fix=(key,change)=>setOverlaps(rows=>rows.map(o=>o.key===key?{...o,...change}:o));
  function include(g){setOverlaps(rows=>rows.some(o=>o.key===g.key)?rows.map(o=>o.key===g.key?{...o,source:g.source}:o):[...rows,{key:g.key,source:g.source,amount:'',eligible:'',basis:''}]);}
  function set(cat,k,v){setD(prev=>({...prev,[cat]:{...prev[cat],[k]:v}}));}
  function submit(evt){evt.preventDefault();action.commit(()=>forecastCommand(r,d,reason,overlaps),(v,c)=>{
    const e=v?.event;return validPin(e)&&e.jobId===job.id&&e.cutoff===cutoff&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.basisSha256===c.basisSha256&&
      e.reason===c.reason&&(!c.overlaps||Array.isArray(e.overlaps)&&e.overlaps.length===c.overlaps.length&&c.overlaps.every(o=>e.overlaps.some(saved=>Object.keys(o).every(k=>o[k]===saved[k]))))&&
      e.categories?.length===c.categories.length&&c.categories.every(row=>{const saved=e.categories.find(x=>x.category===row.category);return saved&&Object.keys(row).every(k=>row[k]===saved[k]);});
  },(_,s)=>reload(s),reload);}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>Estimated cost to complete</legend>
    {r.basis.categories.map(row=>{const cat=row.category,label=costCategories[cat];return <fieldset key={cat}><legend>{label}</legend><p>Classified actual {signedDollars(row.actualCents)} · Eligible actual {signedDollars(row.eligibleActualCents)} · Remaining commitments {signedDollars(row.commitmentCents)}</p>
      {[['eligibleCommitmentCents','Eligible commitment'],['remainingEstimateCents','Remaining estimate'],['eligibleRemainingEstimateCents','Eligible remaining estimate']].map(([k,n])=><label key={k}>{n} {label}
        <input required inputMode="text" value={d[cat][k]} onChange={e=>set(cat,k,e.target.value)}/></label>)}
      <label>Forecast basis {label}<textarea required maxLength={1000} value={d[cat].basis} onChange={e=>set(cat,'basis',e.target.value)}/></label></fieldset>;})}
    {overlaps===undefined?<button className="text-button" type="button" onClick={()=>setOverlaps([])}>Review commitment overlap</button>:<section aria-label="Commitment overlap review"><h6>Commitment overlap review</h6>
      <p>Include the part of a verified commitment that is already in the same category’s remaining estimate.</p><Available {...{api,ctx,job,cutoff,onFailure}} selected={overlaps} onInclude={include}/>
      {overlaps.map(o=>{const l=costLabel(o.source);return <fieldset key={o.key}><legend>{l} · {o.source.vendorName}</legend><p>{costCategories[o.source.category]} · Remaining {signedDollars(o.source.remainingCents)} · Commitment edition {o.source.revision}</p>
        <label>Overlapping amount {l}<input required inputMode="decimal" value={o.amount} onChange={e=>fix(o.key,{amount:e.target.value})}/></label>
        <label>Eligible overlapping amount {l}<input required inputMode="decimal" value={o.eligible} onChange={e=>fix(o.key,{eligible:e.target.value})}/></label>
        <label>Overlap basis {l}<textarea required maxLength={1000} value={o.basis} onChange={e=>fix(o.key,{basis:e.target.value})}/></label>
        <button className="text-button" type="button" onClick={()=>setOverlaps(rows=>rows.filter(v=>v.key!==o.key))}>Remove overlap {l}</button></fieldset>;})}</section>}
    {r.revision>0&&<label>Forecast revision reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}</fieldset>
    {action.error&&<p role="alert">{action.error}</p>}<button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact forecast':'Save cost forecast'}</button></form>;
}
export default function WipWorkpaperForecast({api,ctx,job,cutoff,onFailure}){
  const path=forecastPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[n,setN]=useState('1'),[old,setOld]=useState(null);
  async function load(signal){const v=await api.request(path,{signal});if(!await validForecastView(v,job,cutoff))throw Error('The cost forecast and its accounting cutoff basis could not be verified.');
    if(!signal.aborted){setR(v);setN(String(v.revision||1));setOld(null);}}
  async function history(signal){const rev=Number(n),v=await api.request(path+'/revisions/'+rev,{signal});
    if(v.restricted){if(v.event!==null||v.summary!==null&&(!validPin(v.summary)||v.summary.revision!==rev||!validForecastAmounts(v.summary.totals)))throw Error('The restricted forecast totals could not be verified.');}
    else if(!await validForecast(v?.event,job,cutoff)||v.event.revision!==rev)throw Error('The historical forecast edition could not be verified.');if(!signal.aborted)setOld(v);}
  return <section aria-label="Cost forecast"><h5>Cost forecast</h5><button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(load)}>{r?'Refresh cost forecast':'Open cost forecast'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<><WipCommitments {...{api,ctx,job,onFailure}}/><Available {...{api,ctx,job,cutoff,onFailure}}/>
      {!r.basis&&<p>A current, visible cost classification is required to prepare a forecast.</p>}{r.basis?.conflicts&&<p>Review the conflicting commitment reports before saving a forecast.</p>}
      {r.basis?.scope.external==='restricted'&&<p>The current forecast basis uses the commitment sources visible with your document access.</p>}
      {r.latest&&!r.sourceCurrent&&<p>The sources have changed since this forecast was saved. Review the category amounts before preparing a successor.</p>}
      {r.canSave&&r.basis&&<Editor key={(r.sha256??'')+'/'+r.basis.sha256} {...{api,ctx,job,cutoff,onFailure,r}} reload={load}/>}
      {r.latest&&<ForecastFacts {...{api,ctx,job,cutoff,onFailure}} event={r.latest}/>}
      {r.latestRestricted&&<><p>Additional source access is required to open the saved forecast detail.</p>{r.latestSummary&&<ForecastTotals totals={r.latestSummary.totals}/>}</>}
      {r.revision>=2&&<WipForecastComparison key={r.revision} {...{api,ctx,job,cutoff,onFailure}} maxRevision={r.revision}/>}
      {r.revision>0&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();action.run(history);}}><label>Forecast edition to open<input type="number" min={1} max={r.revision} required value={n} onChange={evt=>{setN(evt.target.value);setOld(null);}}/></label>
        <button className="text-button" disabled={action.locked}>Open cost forecast edition</button></form>}
      {old&&<section aria-label="Historical cost forecast">{old.event?<ForecastFacts {...{api,ctx,job,cutoff,onFailure}} event={old.event}/>:<><p>Forecast sources are restricted.</p>{old.summary&&<ForecastTotals totals={old.summary.totals}/>}</>}</section>}</>}</section>;
}
