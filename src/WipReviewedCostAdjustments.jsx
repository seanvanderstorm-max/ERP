import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {ClassificationTotals,CostClassFacts} from './WipCostClassification.jsx';
import {CostEvidence,readCost} from './WipCostInventory.jsx';
import {adjustmentCommand,adjustmentKinds,adjustmentsPath,bucketKey,bucketNames,verifiedAdjustment,verifiedAdjustments} from './lib/wip-cost-adjustments.mjs';
import {dispositions,permittedDispositions,verifiedClass} from './lib/wip-cost-classification.mjs';
import {costLabel} from './lib/wip-cost-inventory.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';

const nameOf=e=>e.action==='adjust_cost'?adjustmentKinds[e.kind]:e.action==='void_cost_adjustment'?'Void adjustment':'Close adjustment basis';
const bucketText=b=>[bucketNames[b.disposition],b.ruleCode,signedDollars(b.amountCents)].filter(Boolean).join(' · ');
function AdjustmentForm({api,ctx,job,cutoff,onFailure,report,mode,selected,reload,close}){
  const path=adjustmentsPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure});
  const [draft,setDraft]=useState({kind:'reverse',from:'',toRule:'',toDisposition:'',amount:'',adjustmentDate:'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
  const set=(k,v)=>setDraft(d=>({...d,[k]:v})),rule=selected?.applicableRules?.find(r=>r.code===draft.toRule);
  function submit(evt){
    evt.preventDefault();action.commit(()=>adjustmentCommand(report,mode,selected,draft,cutoff),(out,c)=>{
      const e=out?.event;
      return validPin(e)&&e.jobId===job.id&&e.cutoff===cutoff&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&
        e.classification?.sha256===c.classificationSha256&&e.adjustmentDate===c.adjustmentDate&&e.reason===c.reason&&same(e.evidence,c.evidence)&&
        (!c.targetId||e.target?.id===c.targetId&&e.target.sha256===c.targetSha256)&&(!c.key||e.key===c.key&&e.kind===c.kind&&
          e.legs?.some(l=>l.disposition===c.fromDisposition&&l.ruleCode===c.fromRuleCode&&l.amountCents===String(-BigInt(c.amountCents))));
    },async(_,signal)=>{await reload(signal);close();},reload);
  }
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{mode==='adjust_cost'?'Adjust '+costLabel(selected.source):mode==='void_cost_adjustment'?'Void adjustment '+selected.revision:'Close adjustment basis'}</legend>
    {mode==='adjust_cost'&&<>
      <label>Adjustment type<select aria-label="Adjustment type" value={draft.kind} onChange={e=>set('kind',e.target.value)}>{Object.entries(adjustmentKinds).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      <label>From cost bucket<select aria-label="From cost bucket" required value={draft.from} onChange={e=>set('from',e.target.value)}><option value="">Choose source amount</option>
        {selected.buckets.filter(b=>b.disposition!=='reversed'&&b.amountCents!=='0').map(b=><option key={bucketKey(b)} value={bucketKey(b)}>{bucketText(b)}</option>)}</select></label>
      {draft.kind==='reclassify'&&<>{selected.applicableRules.length>0&&<label>New policy rule<select required aria-label="New policy rule" value={draft.toRule} onChange={e=>setDraft(d=>({...d,toRule:e.target.value,toDisposition:''}))}>
        <option value="">Choose a policy rule</option>{selected.applicableRules.map(r=><option key={r.code} value={r.code}>{r.code} · {r.wording}</option>)}</select></label>}
        <label>New cost classification<select required aria-label="New cost classification" value={draft.toDisposition} onChange={e=>set('toDisposition',e.target.value)}>
          <option value="">Choose a classification</option>{permittedDispositions(rule).map(k=><option key={k} value={k}>{dispositions[k]}</option>)}</select></label></>}
      <label>Adjustment amount<input required inputMode="text" value={draft.amount} onChange={e=>set('amount',e.target.value)}/></label></>}
    {mode==='close_adjustment_basis'&&<p>Close this edition’s adjustments to prepare a new classification. The earlier amounts and adjustment evidence stay available under this edition.</p>}
    <label>Adjustment date<input required type="date" min={report.events.at(-1)?.adjustmentDate} max={cutoff} value={draft.adjustmentDate} onChange={e=>set('adjustmentDate',e.target.value)}/></label>
    <label>Cost adjustment reason<textarea required maxLength={1000} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,draft,setDraft,job}} label="Cost adjustment evidence"/>
  </fieldset>{action.error&&<p role="alert">{action.error}</p>}<button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact cost adjustment':mode==='adjust_cost'?'Save cost adjustment':mode==='void_cost_adjustment'?'Confirm void cost adjustment':'Confirm close adjustment basis'}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={close}>Cancel cost adjustment</button></form>;
}
function AdjustmentEvidence({api,ctx,job,event:e}){
  return <section aria-label="Original cost adjustment"><h6>Original cost adjustment {e.revision}</h6><p>{nameOf(e)} · {e.adjustmentDate} · {e.actor}</p>
    {e.source&&<p>{costLabel(e.source)} · {e.source.vendorName} · {signedDollars(e.source.amountCents)}</p>}
    <p style={{whiteSpace:'pre-wrap'}}>{e.reason}</p>{e.legs.length>0&&<ul aria-label="Cost adjustment entries">{e.legs.map(l=><li key={bucketKey(l)}>{bucketText(l)}</li>)}</ul>}
    {e.target&&<p>Voids adjustment {e.target.revision} · <code>{e.target.sha256}</code></p>}
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.evidence} downloadLabel="Download cost adjustment evidence"/>
    <p>Classification edition {e.classification.revision} · <code>{e.classification.sha256}</code></p><p>Adjustment SHA-256 <code>{e.sha256}</code></p></section>;
}
export default function WipReviewedCostAdjustments({api,ctx,job,cutoff,maxRevision,onFailure}){
  const path=adjustmentsPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure});
  const [r,setR]=useState(null),[num,setNum]=useState(''),[form,setForm]=useState(null),[opened,setOpened]=useState(null);
  async function load(signal,n){
    const v=await api.request(path+(n?'?classificationRevision='+n:''),{signal});if(!await verifiedAdjustments(v,job,cutoff,n))throw Error('The classification, adjustment entries and remaining amounts could not be verified.');
    if(!signal.aborted){setR(v);setForm(null);setOpened(null);setNum(String(v.classification?.revision??''));}
  }
  async function original(s){
    const v=await api.request(r.classification.apiPath,{signal:s});if(!await verifiedClass(v?.event,job,cutoff)||!same(eventPin(v.event),eventPin(r.classification)))throw Error('The original cost classification could not be verified.');
    if(!s.aborted)setOpened({classification:v.event});
  }
  async function history(s,e){
    const v=await api.request(path+'/revisions/'+e.revision,{signal:s});if(!await verifiedAdjustment(v?.event,job,cutoff)||!same(v.event,e))throw Error('The selected cost adjustment differs from its saved edition.');
    if(!s.aborted)setOpened({event:v.event});
  }
  async function source(s,v){const proof=await readCost(api,job,cutoff,v.source,s);if(!s.aborted)setOpened({proof});}
  const voided=new Set(r?.events.filter(e=>e.action==='void_cost_adjustment').map(e=>e.target.sha256));
  return <section aria-label="Reviewed cost adjustments"><h6>Reviewed cost adjustments</h6>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>load(s))}>{r?'Refresh cost adjustments':'Open cost adjustments'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<>
      {maxRevision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>load(s,Number(num)));}}>
        <label>Classification basis edition<input required type="number" min="1" max={maxRevision} value={num} onChange={e=>setNum(e.target.value)}/></label>
        <button className="text-button" disabled={action.locked}>Open adjustment basis</button></form>}
      {r.restricted?<p>Additional access is required to inspect the sources for these cost adjustments.</p>:!r.classification?<p>Save a classification to begin recording adjustments.</p>:
        <><p>Classification basis edition {r.classification.revision}{r.closed?' · Closed':r.sourceCurrent?' · Current':' · Earlier edition'}</p>
          <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(original)}>Open original classification basis</button></>}
      {r.originalTotals&&<section aria-label="Original classified amounts"><h6>Original classified amounts</h6><ClassificationTotals totals={r.originalTotals}/></section>}
      {r.adjustedTotals&&<section aria-label="Adjusted classified amounts"><h6>Adjusted classified amounts</h6><ClassificationTotals totals={r.adjustedTotals}/>
        <dl><dt>Reversed cost</dt><dd>{signedDollars(r.reversedCents)}</dd></dl></section>}
      {r.items.length>0&&<table><caption>Remaining amounts by source and policy rule</caption><thead><tr><th>Original cost</th><th>Remaining amounts</th><th>Adjustment</th></tr></thead><tbody>
        {r.items.map(v=><tr key={v.key}><th scope="row"><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>source(s,v))}>Open adjustment source {costLabel(v.source)}</button></th>
          <td>{v.buckets.map(b=><div key={bucketKey(b)}>{bucketText(b)}</div>)}</td><td>{r.canRecord&&!form&&v.buckets.some(b=>b.amountCents!=='0'&&b.disposition!=='reversed')&&<button className="text-button" type="button"
            onClick={()=>setForm({mode:'adjust_cost',selected:v})}>Adjust cost {costLabel(v.source)}</button>}</td></tr>)}</tbody></table>}
      {r.events.length>0&&<ol aria-label="Cost adjustment history">{r.events.map(e=><li key={e.id}><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>history(s,e))}>Open cost adjustment {e.revision}</button>
        {' · '}{nameOf(e)} · {e.adjustmentDate}{voided.has(e.sha256)&&' · Voided'} {!form&&r.canVoid&&e.action==='adjust_cost'&&!voided.has(e.sha256)&&<button type="button" className="text-button"
          onClick={()=>setForm({mode:'void_cost_adjustment',selected:e})}>Void cost adjustment {e.revision}</button>}</li>)}</ol>}
      {r.canClose&&!form&&<button className="text-button" type="button" onClick={()=>setForm({mode:'close_adjustment_basis'})}>Close adjustment basis</button>}
      {form&&<AdjustmentForm key={form.mode+'/'+(form.selected?.key??form.selected?.id??'')} report={r} {...{api,ctx,job,cutoff,onFailure,...form}} reload={s=>load(s,r.classification.revision)} close={()=>setForm(null)}/>}
      {opened?.event&&<AdjustmentEvidence {...{api,ctx,job}} event={opened.event}/>}
      {opened?.classification&&<CostClassFacts {...{api,ctx,job,cutoff,onFailure}} event={opened.classification}/>}
      {opened?.proof&&<CostEvidence {...{api,ctx,job}} proof={opened.proof}/>}</>}</section>;
}
