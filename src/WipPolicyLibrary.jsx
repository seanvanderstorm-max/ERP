import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {authenticPolicy,blankRule,canReadPolicies,comparePolicyData,policyCategories,policyCommand,policyDraft,policyMethods,policyPath,policyTreatments,verifyPolicyPage} from './lib/wip-policy.mjs';
import {same,validPin} from './lib/collection-applications.mjs';
import WorkpaperHistory from './WorkpaperHistory.jsx';
import WipPolicyReview from './WipPolicyReview.jsx';
const opts=names=>Object.entries(names).map(([k,label])=><option key={k} value={k}>{label}</option>);
function Rule({r}){return <><strong>{r.code} · {policyCategories[r.category]} · {policyTreatments[r.treatment]}</strong><p style={{whiteSpace:'pre-wrap'}}>{r.wording}</p></>;}
export function PolicyFacts({edition}){
  const d=edition.data;
  return <section aria-label={'Policy edition '+edition.revision}><h5>{d.name} · Edition {edition.revision}</h5><p>Proposed recognition method · {policyMethods[d.method]}</p>
    <p>Effective {d.effectiveDate} · Review through {d.reviewDate}</p>
    <p>Policy source {d.sourceReference} · Prepared by {edition.actor}</p>
    <ul>{d.rules.map(r=><li key={r.code}><Rule r={r}/></li>)}</ul>
    {d.reason&&<p>Revision reason · {d.reason}</p>}<p>Edition SHA-256 <code>{edition.sha256}</code></p></section>;
}
function Editor({api,ctx,branch,latest,onSave,onCancel,onFailure}){
  const path=policyPath(branch)+(latest?'/'+latest.policyId:''),action=useAmendmentAction({api,ctx,path,onFailure}),[d,setDraft]=useState(()=>policyDraft(latest));
  function set(k,v){setDraft(current=>({...current,[k]:v}));}
  function rule(i,k,v){setDraft(current=>({...current,rules:current.rules.map((r,n)=>n===i?{...r,[k]:v}:r)}));}
  function add(){let n=1;while(d.rules.some(r=>r.code==='RULE-'+n))n++;set('rules',[...d.rules,blankRule(n)]);}
  function save(e){
    e.preventDefault();action.commit(()=>policyCommand(d,latest),(resp,c)=>{
      const v=resp?.event;if(!validPin(v)||v.action!==c.action||v.branchId!==branch||latest&&v.policyId!==latest.policyId||v.revision!==c.expectedRevision+1||v.previousSha256!==c.expectedSha256)return false;
      return ['name','method','effectiveDate','reviewDate','sourceReference','reason','rules'].every(k=>same(v.data?.[k],c[k]));
    },(resp,signal)=>onSave(signal,resp.event.policyId),async signal=>{if(latest)await onSave(signal,latest.policyId);});
  }
  return <form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>{latest?'Revise policy':'Propose a policy'}</legend>
    <label>Policy name<input required maxLength={160} value={d.name} onChange={e=>set('name',e.target.value)}/></label>
    <label>Recognition method<select required aria-label="Recognition method" value={d.method} onChange={e=>set('method',e.target.value)}><option value="">Select method</option>{opts(policyMethods)}</select></label>
    <label>Policy effective date<input required type="date" value={d.effectiveDate} onChange={e=>set('effectiveDate',e.target.value)}/></label>
    <label>Review through date<input required type="date" min={d.effectiveDate} value={d.reviewDate} onChange={e=>set('reviewDate',e.target.value)}/></label>
    <label>Policy source reference<input required maxLength={200} value={d.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
    {d.rules.map((r,i)=><fieldset key={i}><legend>Cost rule {i+1}</legend>
      <label>Rule code {i+1}<input required maxLength={40} value={r.code} onChange={e=>rule(i,'code',e.target.value)}/></label>
      <label>Cost category {i+1}<select aria-label={'Cost category '+(i+1)} required value={r.category} onChange={e=>rule(i,'category',e.target.value)}><option value="">Select category</option>{opts(policyCategories)}</select></label>
      <label>Cost treatment {i+1}<select aria-label={'Cost treatment '+(i+1)} required value={r.treatment} onChange={e=>rule(i,'treatment',e.target.value)}><option value="">Select treatment</option>{opts(policyTreatments)}</select></label>
      <label>Rule wording {i+1}<textarea required rows={3} maxLength={1000} value={r.wording} onChange={e=>rule(i,'wording',e.target.value)}/></label>
      {d.rules.length>1&&<button type="button" className="text-button" onClick={()=>set('rules',d.rules.filter((_,n)=>i!==n))}>Remove cost rule {i+1}</button>}</fieldset>)}
    <button type="button" className="text-button" onClick={add}>Add cost rule</button>
    {latest&&<label>Policy revision reason<input required maxLength={500} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>}
  </fieldset>{action.error&&<p role="alert">{action.error}</p>}
    <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact policy edition':'Save policy edition'}</button>
    <button className="text-button" type="button" disabled={action.locked} onClick={onCancel}>Cancel policy entry</button></form>;
}
const fieldNames={name:'Policy name',method:'Recognition method',effectiveDate:'Effective date',reviewDate:'Review through',sourceReference:'Policy source'};
function Compare({api,ctx,branch,latest,onFailure}){
  const path=policyPath(branch)+'/'+latest.policyId+'/revisions/',action=useAmendmentAction({api,ctx,path,onFailure});
  const [earlier,setEarlier]=useState(String(latest.revision-1)),[later,setLater]=useState(String(latest.revision)),[comparison,setComparison]=useState(null);
  async function compare(signal){
    const a=Number(earlier),b=Number(later);if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||a>=b||b>latest.revision)throw Error('Choose an earlier and a later saved edition.');
    const [x,y]=await Promise.all([a,b].map(rev=>api.request(path+rev,{signal}).then(r=>r.event)));
    if(!await authenticPolicy(x,branch,latest.policyId)||!await authenticPolicy(y,branch,latest.policyId)||x.revision!==a||y.revision!==b)throw Error('The selected policy editions could not be verified.');
    if(!signal.aborted)setComparison({earlier:x,later:y,...comparePolicyData(x,y)});
  }
  return <section aria-label="Policy edition comparison"><form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(compare);}}>
    <fieldset disabled={action.locked}><legend>Compare saved policy editions</legend>
      <label>Earlier policy revision<input type="number" min={1} max={latest.revision-1} required value={earlier} onChange={e=>{setEarlier(e.target.value);setComparison(null);}}/></label>
      <label>Later policy revision<input type="number" min={Number(earlier)+1} max={latest.revision} required value={later} onChange={e=>{setLater(e.target.value);setComparison(null);}}/></label>
    </fieldset><button className="button secondary" disabled={action.locked}>Compare policy editions</button></form>
    {action.error&&<p role="alert">{action.error}</p>}{comparison&&<><h5>Edition {comparison.earlier.revision} to {comparison.later.revision}</h5>
      {comparison.fields.map(f=><p key={f.field}>{fieldNames[f.field]} · {f.field==='method'?policyMethods[f.before]:f.before} → {f.field==='method'?policyMethods[f.after]:f.after}</p>)}
      {comparison.rules.map(r=><article key={r.code}><h6>{r.code} · {r.before&&r.after?'Changed':r.before?'Removed':'Added'}</h6>
        {r.before&&<div>Earlier<Rule r={r.before}/></div>}{r.after&&<div>Later<Rule r={r.after}/></div>}</article>)}
      {comparison.orderChanged&&<p>The ordering of existing cost rules changed.</p>}
      {!comparison.fields.length&&!comparison.rules.length&&!comparison.orderChanged&&<p>The policy terms and cost rules are the same in these editions.</p>}
      <p>Earlier source <code>{comparison.earlier.sha256}</code> · Later source <code>{comparison.later.sha256}</code></p></>}</section>;
}
function BranchPolicies({api,ctx,branch,refreshToken,onFailure}){
  const path=policyPath(branch),action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[trail,setTrail]=useState([null]),[selection,setSelection]=useState(null),[edit,setEdit]=useState(false);
  async function list(signal,cursors){
    const q=new URLSearchParams({limit:'25'}),after=cursors.at(-1);if(after)q.set('afterId',after);
    const r=await api.request(path+'?'+q,{signal});if(!await verifyPolicyPage(r,branch,after,25))throw Error('The policy list could not be verified for this branch.');
    if(!signal.aborted){setPage(r);setTrail(cursors);setSelection(null);setEdit(false);}
  }
  async function open(signal,id){
    const r=await api.request(path+'/'+id,{signal});if(r?.financialEffect!=='none'||typeof r.canRevise!=='boolean'||!await authenticPolicy(r.latest,branch,id))throw Error('Refresh this policy to verify the current saved edition.');
    if(!signal.aborted){setSelection(r);setEdit(false);}
  }
  useEffect(()=>{action.run(s=>list(s,[null]));},[branch,refreshToken]);
  return <>{action.error&&<p role="alert">{action.error}</p>}
    {selection?<section aria-label="Selected WIP policy"><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>list(s,trail))}>Back to branch policies</button>
      <PolicyFacts edition={selection.latest}/><WipPolicyReview key={'review'+selection.latest.sha256} latest={selection.latest} {...{api,ctx,branch,onFailure}}/>{selection.canRevise&&!edit&&<button type="button" className="button secondary" onClick={()=>setEdit(true)}>Revise policy</button>}
      {edit&&<Editor key={selection.latest.sha256} latest={selection.latest} {...{api,ctx,branch,onFailure}} onSave={open} onCancel={()=>setEdit(false)}/>}
      {selection.latest.revision>1&&<Compare key={selection.latest.sha256} latest={selection.latest} {...{api,ctx,branch,onFailure}}/>}
      <WorkpaperHistory key={'h'+selection.latest.sha256} {...{api,ctx,onFailure}} path={path+'/'+selection.latest.policyId} label="policy" head={selection.latest} verify={v=>authenticPolicy(v,branch,selection.latest.policyId)} render={v=><PolicyFacts edition={v}/>}/>
    </section>:edit?<Editor latest={null} {...{api,ctx,branch,onFailure}} onSave={open} onCancel={()=>setEdit(false)}/>:page&&<>
      {page.canCreate&&<button className="button secondary" type="button" onClick={()=>setEdit(true)}>New WIP policy</button>}
      {!page.items.length&&<p>No WIP policies have been proposed in this branch.</p>}
      {page.items.map(v=><article key={v.policyId}><h5>{v.data.name}</h5><p>{policyMethods[v.data.method]} · Edition {v.revision} · Effective {v.data.effectiveDate} · Review through {v.data.reviewDate}</p>
        <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,v.policyId))}>Open policy {v.data.name}</button></article>)}
      {(trail.length>1||page.nextAfterId)&&<nav aria-label="WIP policy pages"><button className="text-button" type="button" disabled={action.locked||trail.length===1} onClick={()=>action.run(s=>list(s,trail.slice(0,-1)))}>Previous policies</button>
        <button className="text-button" type="button" disabled={action.locked||!page.nextAfterId} onClick={()=>action.run(s=>list(s,[...trail,page.nextAfterId]))}>Next policies</button></nav>}</>}</>;
}
export default function WipPolicyLibrary({api,ctx,scope,initialBranch,onFailure,onBack}){
  const [branch,setBranch]=useState(initialBranch??ctx.branchIds[0]?.toLowerCase()),[refresh,setRefresh]=useState(0);
  if(!canReadPolicies(ctx))return null;
  return <section aria-label="WIP recognition policies" className="card padded"><div className="section-head"><h3>WIP recognition policies</h3>
    {onBack&&<button type="button" className="button secondary" onClick={onBack}>Back to jobs</button>}</div>
    <label>Policy branch<select aria-label="Policy branch" value={branch} onChange={e=>{setBranch(e.target.value);setRefresh(0);}}>
      {ctx.branchIds.map(id=><option key={id} value={id.toLowerCase()}>{scope.branches.find(b=>b.id.toLowerCase()===id.toLowerCase())?.name??id}</option>)}</select></label>
    <button type="button" className="button secondary" onClick={()=>setRefresh(n=>n+1)}>Find WIP policies</button>
    <BranchPolicies key={branch+'/'+refresh} {...{api,ctx,branch,onFailure}} refreshToken={refresh}/></section>;
}
