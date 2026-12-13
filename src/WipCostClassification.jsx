import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {CostEvidence,readCost,SavedCostInventory} from './WipCostInventory.jsx';
import {PolicyFacts} from './WipPolicyLibrary.jsx';
import {actualInventory,costCategoryName,costLabel} from './lib/wip-cost-inventory.mjs';
import {classCommand,classPath,dispositions,newCostPortion,permittedDispositions,validClassTotals,verifiedClass,verifiedClassView,wholeDecisions} from './lib/wip-cost-classification.mjs';
import {authenticPolicy,policyTreatments} from './lib/wip-policy.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import WipReviewedCostAdjustments from './WipReviewedCostAdjustments.jsx';

export function ClassificationTotals({totals:t}){
  return <dl><dt>Selected source cost</dt><dd>{signedDollars(t.sourceCents)}</dd><dt>Eligible cost</dt><dd>{signedDollars(t.eligibleCents)}</dd>
    <dt>Excluded cost</dt><dd>{signedDollars(t.excludedCents)}</dd><dt>Awaiting evidence</dt><dd>{signedDollars(t.awaitingEvidenceCents)}</dd></dl>;
}
export function CostClassFacts({api,ctx,job,cutoff,event:e,onFailure}){
  const action=useAmendmentAction({api,ctx,path:classPath(job,cutoff)+'/'+e.revision,onFailure}),[opened,setOpened]=useState(null);
  function item(s){action.run(async signal=>{const proof=await readCost(api,job,cutoff,s,signal);if(!signal.aborted)setOpened({proof});});}
  async function inventory(signal){
    const r=await api.request(e.inventory.apiPath,{signal});if(!await actualInventory(r?.event,job,cutoff)||!same(eventPin(r.event),eventPin(e.inventory))||r.event.totalCents!==e.totals.sourceCents)throw Error('The selected inventory differs from the classified cost sources.');
    if(!signal.aborted)setOpened({inventory:r.event});
  }
  async function policy(signal){
    const r=await api.request(e.policy.apiPath,{signal});if(!await authenticPolicy(r?.event,job.branchId,e.policy.policyId)||!same(eventPin(r.event),eventPin(e.policy))||
      e.items.some(v=>(v.portions??[v]).some(p=>p.rule&&!r.event.data.rules.some(rule=>same(rule,p.rule)))))throw Error('The named classification rules differ from the original policy.');
    if(!signal.aborted)setOpened({policy:r.event});
  }
  return <section aria-label={'Saved cost classification edition '+e.revision}><h6>Saved cost classification edition {e.revision}</h6><ClassificationTotals totals={e.totals}/>
    <p>{e.policy.name} · Policy edition {e.policy.revision} · Selected inventory edition {e.inventory.revision}</p>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(policy)}>Open classification policy</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(inventory)}>Open classified inventory</button>
    {e.items.length>0&&<table><caption>Classification by selected source</caption><thead><tr><th>Source</th><th>Cost</th><th>Classification</th><th>Policy rule and reason</th></tr></thead>
      <tbody>{e.items.map(v=><tr key={v.key}><th scope="row"><button type="button" className="text-button" disabled={action.locked} onClick={()=>item(v.source)}>Open classified source {costLabel(v.source)}</button></th>
        <td>{signedDollars(v.amountCents)}</td><td>{v.portions?'Split cost':dispositions[v.disposition]}</td><td>{v.portions?<ol aria-label={'Saved portions '+costLabel(v.source)}>
          {v.portions.map((p,n)=><li key={n}>{signedDollars(p.amountCents)} · {dispositions[p.disposition]} · {p.ruleCode??'No applicable rule'} · {p.rule?.wording} · {p.reason}</li>)}</ol>:
          <>{v.rule?<><strong>{v.rule.code}</strong> · {v.rule.wording}</>:'No applicable rule'} · {v.reason}</>}</td></tr>)}</tbody></table>}
    {e.reason&&<p>Revision reason · {e.reason}</p>}<p>Classified by {e.actor} · <code>{e.sha256}</code></p>
    {action.error&&<p role="alert">{action.error}</p>}{opened?.proof&&<CostEvidence {...{api,ctx,job}} proof={opened.proof}/>}
    {opened?.inventory&&<SavedCostInventory {...{api,ctx,job,cutoff,onFailure}} event={opened.inventory}/>}
    {opened?.policy&&<PolicyFacts edition={opened.policy}/>}</section>;
}
function Portions({v,r,portions,set}){
  const edit=(n,fields)=>set(portions.map((p,i)=>n===i?{...p,...fields}:p));
  return <section aria-label={'Split portions '+costLabel(v.source)}>
    {portions.map((p,n)=>{const rule=r.rules.find(k=>k.code===p.ruleCode),num=n+1;return <fieldset key={n}><legend>Portion {num}</legend>
      <label>Portion amount {num}<input required inputMode="text" value={p.amount} onChange={e=>edit(n,{amount:e.target.value})}/></label>
      {v.applicableRules.length>0&&<label>Portion rule {num}<select required aria-label={'Portion rule '+num} value={p.ruleCode} onChange={e=>edit(n,{ruleCode:e.target.value,disposition:''})}>
        <option value="">Choose a named rule</option>{r.rules.filter(k=>v.applicableRules.includes(k.code)).map(k=><option key={k.code} value={k.code}>{k.code} · {policyTreatments[k.treatment]}</option>)}</select></label>}
      {rule&&<p>{rule.wording}</p>}
      <label>Portion classification {num}<select required aria-label={'Portion classification '+num} value={p.disposition} disabled={Boolean(v.applicableRules.length&&!rule)} onChange={e=>edit(n,{disposition:e.target.value})}>
        <option value="">Choose a classification</option>{permittedDispositions(rule).map(k=><option key={k} value={k}>{dispositions[k]}</option>)}</select></label>
      <label>Portion reason {num}<input required maxLength={500} value={p.reason} onChange={e=>edit(n,{reason:e.target.value})}/></label>
      {portions.length>2&&<button type="button" className="text-button" onClick={()=>set(portions.filter((_,i)=>i!==n))}>Remove portion {num}</button>}</fieldset>;})}
    <button type="button" className="text-button" onClick={()=>set([...portions,newCostPortion()])}>Add cost portion</button>
  </section>;
}
function Editor({api,ctx,job,cutoff,report:r,reload,onFailure}){
  const path=classPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[draft,setDraft]=useState(()=>wholeDecisions(r)),[reason,setReason]=useState(''),[proof,setProof]=useState(null);
  function set(key,values){setDraft(v=>new Map(v).set(key,{...v.get(key),...values}));}
  function submit(evt){evt.preventDefault();action.commit(()=>classCommand(r,draft,reason),(resp,c)=>{
    const e=resp?.event,decisions=new Map(c.decisions.map(d=>[d.key,d]));return validPin(e)&&e.jobId===job.id&&e.cutoff===cutoff&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&
      e.inventory?.sha256===c.inventorySha256&&validClassTotals(e.totals)&&e.items?.length===c.decisions.length&&e.items.every(v=>{
        const d=decisions.get(v.key);if(!d)return false;
        if(!d.portions)return v.disposition===d.disposition&&v.ruleCode===d.ruleCode&&v.reason===d.reason;
        const parts=v.portions??[v];return parts.length===d.portions.length&&parts.every((p,n)=>['amountCents','disposition','ruleCode','reason'].every(k=>p[k]===d.portions[n][k]));});
  },(_,s)=>reload(s),reload);}
  if(!r.canSave)return null;
  return <><form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>Classify selected inventory</legend><p>{r.policy.name} · Policy edition {r.policy.revision} · Inventory edition {r.inventory.revision}</p>
    {r.rows.map(v=>{const d=draft.get(v.key),label=costLabel(v.source),rule=r.rules.find(p=>p.code===d.ruleCode),permitted=permittedDispositions(rule);
      return <fieldset key={v.key}><legend>{label} · {v.source.vendorName}</legend><p>{costCategoryName(v.source.category)} · {signedDollars(v.source.amountCents)}</p>
        <button className="text-button" type="button" onClick={()=>action.run(async s=>{const p=await readCost(api,job,cutoff,v.source,s);if(!s.aborted)setProof(p);})}>Inspect classification evidence {label}</button>
        {d.portions?<><Portions {...{v,r}} portions={d.portions} set={portions=>set(v.key,{portions})}/>
          <button type="button" className="text-button" onClick={()=>set(v.key,{portions:undefined,ruleCode:'',disposition:'',reason:''})}>Classify whole cost</button></>:
        <>{v.source.amountCents!=='0'&&<button type="button" className="text-button"
          onClick={()=>set(v.key,{portions:[{...newCostPortion(),ruleCode:d.ruleCode,reason:d.reason,disposition:d.disposition},newCostPortion()]})}>Split cost {label}</button>}
        {v.applicableRules.length?<label>Policy rule {label}<select aria-label={'Policy rule '+label} required value={d.ruleCode} onChange={e=>set(v.key,{ruleCode:e.target.value,disposition:''})}>
          <option value="">Choose a named rule</option>{r.rules.filter(p=>v.applicableRules.includes(p.code)).map(p=><option key={p.code} value={p.code}>{p.code} · {policyTreatments[p.treatment]}</option>)}</select></label>:
          <p>No rule in the assigned policy covers this source category. Record the policy gap under awaiting evidence.</p>}
        {rule&&<p style={{whiteSpace:'pre-wrap'}}>{rule.wording}</p>}
        <label>Classification {label}<select aria-label={'Classification '+label} required disabled={Boolean(v.applicableRules.length&&!rule)} value={d.disposition}
          onChange={e=>set(v.key,{disposition:e.target.value})}><option value="">Choose a classification</option>{permitted.map(k=><option key={k} value={k}>{dispositions[k]}</option>)}</select></label>
        <label>Classification reason {label}<input aria-label={'Classification reason '+label} required maxLength={500} value={d.reason} onChange={e=>set(v.key,{reason:e.target.value})}/></label></>}</fieldset>;
    })}{!r.rows.length&&<p>The saved inventory contains zero selected costs.</p>}
    {r.revision>0&&<label>Classification revision reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
    </fieldset>{action.error&&<p role="alert">{action.error}</p>}<button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact cost classification':'Save cost classification'}</button></form>
    {proof&&<CostEvidence {...{api,ctx,job,proof}}/>}</>;
}
export default function WipCostClassification({api,ctx,job,cutoff,onFailure}){
  const path=classPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[num,setNum]=useState('1'),[old,setOld]=useState(null);
  async function open(signal){
    const v=await api.request(path,{signal});if(!await verifiedClassView(v,job,cutoff))throw Error('The selected cost inventory and assignment rules could not be verified.');
    if(!signal.aborted){setR(v);setOld(null);setNum(String(v.revision||1));}
  }
  async function history(signal){
    const n=Number(num);if(!Number.isSafeInteger(n)||n<1||n>r.revision)throw Error('Choose a saved classification edition.');
    const v=await api.request(path+'/revisions/'+n,{signal});
    if(v.restricted){if(v.event!==null||v.summary!==null&&(!validPin(v.summary)||v.summary.revision!==n||!validClassTotals(v.summary.totals)))throw Error('The restricted totals could not be verified.');}
    else if(!await verifiedClass(v?.event,job,cutoff)||v.event.revision!==n)throw Error('The historical classification could not be verified.');
    if(!signal.aborted)setOld(v);
  }
  return <section aria-label="Cost classification"><h5>Cost classification</h5><button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(open)}>{r?'Refresh cost classification':'Open cost classification'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<>
      {!r.inventory&&<p>A visible selected inventory for the current assignment is required to classify costs.</p>}
      {r.latest&&!r.sourceCurrent&&<p>The saved classification uses an earlier inventory or policy. Review the current sources before recording new classifications.</p>}
      <Editor key={(r.sha256??'')+'/'+(r.inventory?.sha256??'')+'/'+(r.policy?.sha256??'')} {...{api,ctx,job,cutoff,onFailure}} report={r} reload={open}/>
      {r.latest&&<CostClassFacts {...{api,ctx,job,cutoff,onFailure}} event={r.latest}/>}
      <WipReviewedCostAdjustments key={r.sha256??'no-classification'} {...{api,ctx,job,cutoff,onFailure}} maxRevision={r.revision}/>
      {r.latestRestricted&&<><p>Additional source access is required to open the classified cost lines.</p>{r.latestSummary&&<ClassificationTotals totals={r.latestSummary.totals}/>}</>}
      {r.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(history);}}><label>Classification edition to open<input required min={1} max={r.revision} type="number" value={num}
        onChange={e=>{setNum(e.target.value);setOld(null);}}/></label><button className="text-button" disabled={action.locked}>Open cost classification edition</button></form>}
      {old&&<section aria-label="Historical cost classification">{old.event?<CostClassFacts {...{api,ctx,job,cutoff,onFailure}} event={old.event}/>:
        <><p>Classified source details are restricted.</p>{old.summary&&<ClassificationTotals totals={old.summary.totals}/>}</>}</section>}</>}</section>;
}
