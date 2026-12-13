import React,{useState} from 'react';
import JobSignedContract,{readJobBase,SignedContractFacts} from './JobSignedContract.jsx';
import WipPerformanceObligations from './WipPerformanceObligations.jsx';
import WipPolicyLibrary from './WipPolicyLibrary.jsx';
import WipPolicyAssignment from './WipPolicyAssignment.jsx';
import WipSignedChanges from './WipSignedChanges.jsx';
import WipPendingChanges from './WipPendingChanges.jsx';
import WipCostSources from './WipCostSources.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {authenticFact,authenticJobBase,clauseDraft,clauseKinds,contractFactPath,jobBasePath,linkedFactToBase,prepareFacts,validBasePin} from './lib/wip-contract-facts.mjs';
import {digest,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

function ClauseEditor({kind,group,change}){
  const set=(i,k,v)=>change({...group,lines:group.lines.map((l,n)=>n===i?{...l,[k]:v}:l)});
  function add(){let n=1;while(group.lines.some(c=>c.code===kind.toUpperCase()+'-'+n))n++;
    change({...group,lines:[...group.lines,{kind,code:kind.toUpperCase()+'-'+n,locator:'',wording:''}]});}
  return <fieldset><legend>{clauseKinds[kind]}</legend>
    <label><input type="checkbox" checked={group.missing} onChange={e=>change({...group,missing:e.target.checked})}/>Not stated in signed source</label>
    {group.missing?<label>Reason not stated<input required maxLength={500} value={group.reason} onChange={e=>change({...group,reason:e.target.value})}/></label>:
      <>{group.lines.map((line,i)=><div key={i}><label>Clause code {i+1}<input required maxLength={40} value={line.code} onChange={e=>set(i,'code',e.target.value)}/></label>
        <label>Clause location {i+1}<input required maxLength={200} placeholder="Page or section" value={line.locator} onChange={e=>set(i,'locator',e.target.value)}/></label>
        <label>Clause wording {i+1}<textarea required maxLength={4000} rows={3} value={line.wording} onChange={e=>set(i,'wording',e.target.value)}/></label>
        {group.lines.length>1&&<button type="button" className="text-button" onClick={()=>change({...group,lines:group.lines.filter((_,n)=>n!==i)})}>Remove clause {i+1}</button>}</div>)}
        <button type="button" className="text-button" onClick={add}>Add clause</button></>}
  </fieldset>;
}
function FactSummary({api,ctx,job,fact,onFailure}){
  const [base,setBase]=useState(null),path=jobBasePath(job)+'/revisions/'+fact.base.revision,action=useAmendmentAction({api,ctx,path,onFailure});
  async function open(signal){
    const r=await api.request(path,{signal});
    if(!await authenticJobBase(r?.base,job)||!linkedFactToBase(fact,r.base))throw Error('The actual signed contract does not match the cited revision.');
    if(!signal.aborted)setBase(r.base);
  }
  return <section aria-label={'Saved contract facts revision '+fact.revision}><h5>Contract facts revision {fact.revision}</h5>
    <p>{fact.base.contractReference} · Signed {fact.base.signedDate} · Original price {signedDollars(fact.base.originalAmountCents)} · Signed source revision {fact.base.revision}</p>
    {Object.entries(clauseKinds).map(([kind,title])=><section key={kind} aria-label={'Saved '+title}><h6>{title}</h6>
      {fact.data.clauses.filter(c=>c.kind===kind).map(c=><div key={c.code}><strong>{c.code} · {c.locator}</strong><p style={{whiteSpace:'pre-wrap'}}>{c.wording}</p></div>)}
      {fact.data.notStated.filter(v=>v.kind===kind).map(v=><p key={v.kind}>Not stated · {v.reason}</p>)}</section>)}
    {fact.data.reason&&<p>Revision reason · {fact.data.reason}</p>}<p>Recorded by {fact.actor} · <code>{fact.sha256}</code></p>
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(open)}>Open cited signed contract</button>
    {action.error&&<p role="alert">{action.error}</p>}{base&&<section aria-label="Cited signed contract"><h6>Cited signed contract</h6><SignedContractFacts {...{api,ctx,base}} cited/></section>}
  </section>;
}
function FactJournal({api,ctx,job,report,reload,onFailure}){
  const path=contractFactPath(job),action=useAmendmentAction({api,ctx,path,onFailure});
  const [draft,setDraft]=useState(()=>!report.latest&&!report.latestRestricted&&report.canSave?clauseDraft(null):null),[history,setHistory]=useState(null),[historical,setHistorical]=useState(null);
  async function load(signal){setDraft(null);setHistory(null);setHistorical(null);await reload(signal);}
  function submit(e){
    e.preventDefault();action.commit(()=>prepareFacts(report,draft),(r,cmd)=>{const v=r?.event;return validPin(v)&&v.action===cmd.action&&v.jobId===job.id&&v.branchId===job.branchId&&v.customerId===job.customerId&&
      v.revision===cmd.expectedRevision+1&&v.previousSha256===cmd.expectedSha256&&v.base?.sha256===cmd.baseSha256&&v.base.revision===cmd.baseRevision&&
      same(v.data,{clauses:cmd.clauses,notStated:cmd.notStated,reason:cmd.reason});},(_,signal)=>load(signal),load);
  }
  async function browse(signal,more){
    const before=more?history.nextBeforeRevision:null,r=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
    if(!Array.isArray(r.items)||r.items.length>25)throw Error('Refresh the contract facts history.');
    let rev=before??report.revision+1;
    let wanted=more?(history.items.at(-1)?.previousSha256??null):report.sha256;
    for(const e of r.items){
      if(!validPin(e)||e.revision!==rev-1||wanted&&e.sha256!==wanted||!e.restricted&&!await authenticFact(e,job))throw Error('The contract facts history could not be verified.');
      rev=e.revision;wanted=e.previousSha256??null;
    }
    if(rev>1&&r.nextBeforeRevision!==rev||rev===1&&r.nextBeforeRevision!==null)throw Error('Refresh the history before opening another page.');
    if(!signal.aborted)setHistory({...r,items:[...(more?history.items:[]),...r.items]});
  }
  async function openEdition(signal,item){
    const r=await api.request(path+'/revisions/'+item.revision,{signal});
    if(!await authenticFact(r?.event,job)||r.event.id!==item.id||r.event.sha256!==item.sha256)throw Error('The selected contract facts edition could not be verified.');
    if(!signal.aborted)setHistorical(r.event);
  }
  return <section aria-label="WIP contract clause register"><h4>Signed clauses for WIP review</h4>
    {report.base?<p>Verified source {report.base.contractReference} · Revision {report.base.revision} · Original price {signedDollars(report.base.originalAmountCents)}</p>:
      <p>Record the signed job contract and have a second staff member verify it before entering clauses.</p>}
    {report.latestRestricted&&<p>The preceding facts cite a private signed document. Document access is required to view its wording.</p>}
    {report.latest&&<><FactSummary key={report.latest.sha256} {...{api,ctx,job,onFailure}} fact={report.latest}/>
      {report.base?.sha256!==report.latest.base.sha256&&<p>The saved clauses cite an earlier signed source. Review the current contract before recording another edition.</p>}</>}
    {report.canSave&&!draft&&<button type="button" className="button secondary" disabled={action.locked} onClick={()=>setDraft(clauseDraft(report.latest?.base.sha256===report.base.sha256?report.latest:null))}>
      {report.revision?'Edit contract facts':'Enter contract facts'}</button>}
    {draft&&report.canSave&&<form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>Cite the signed contract</legend>
      {Object.keys(clauseKinds).map(kind=><ClauseEditor key={kind} {...{kind}} group={draft.groups[kind]} change={group=>setDraft(d=>({...d,groups:{...d.groups,[kind]:group}}))}/>)}
      {report.revision>0&&<label>Contract facts revision reason<input maxLength={500} required value={draft.reason} onChange={e=>setDraft({...draft,reason:e.target.value})}/></label>}
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact contract facts':'Save contract facts'}</button>
      <button className="text-button" type="button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel clause entry</button></form>}
    {action.error&&<p role="alert">{action.error}</p>}
    {report.revision>0&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,false))}>{history?'Refresh contract facts history':'View contract facts history'}</button>}
    {history&&<><ol aria-label="Contract facts history">{history.items.map(v=><li key={v.id}>{v.restricted?<>Revision {v.revision} · Private signed document access required</>:
      <button type="button" disabled={action.locked} className="text-button" onClick={()=>action.run(s=>openEdition(s,v))}>Open contract facts revision {v.revision}</button>}</li>)}</ol>
      {history.nextBeforeRevision&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,true))}>Load earlier contract facts revisions</button>}</>}
    {historical&&<section aria-label="Historical contract facts"><FactSummary key={historical.sha256} {...{api,ctx,job,onFailure}} fact={historical}/></section>}
  </section>;
}
function Panel({api,ctx,job,scope,onFailure}){
  const path=contractFactPath(job),finance=ctx.grants.includes('finance:read'),action=useAmendmentAction({api,ctx,path,onFailure}),[view,setView]=useState(null),[policies,setPolicies]=useState(false);
  async function open(signal){
    const [base,facts]=await Promise.all([readJobBase(api,job,signal),finance?api.request(path,{signal}):null]);
    if(finance&&(!facts||facts.financialEffect!=='none'||typeof facts.canSave!=='boolean'||!Number.isSafeInteger(facts.revision)||facts.revision<0||(facts.revision===0?facts.sha256!==null:!digest(facts.sha256))||
      facts.base!==null&&!validBasePin(facts.base,job)||facts.latest!==null&&(!await authenticFact(facts.latest,job)||facts.latest.sha256!==facts.sha256||facts.latest.revision!==facts.revision)||
      typeof facts.latestRestricted!=='boolean'||facts.latestRestricted&&(facts.latest!==null||!facts.revision)||!facts.latestRestricted&&Boolean(facts.revision)!==Boolean(facts.latest)||
      facts.canSave&&!facts.base||facts.base?.sha256!==(base.base?.status==='verified'?base.base.sha256:undefined)))throw Error('Refresh the job to verify its contract facts and signed source.');
    if(!signal.aborted)setView({base,facts});
  }
  return <section aria-label="Contract facts" className="card padded"><h3>Contract facts</h3>
    <button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(open)}>{view?'Refresh contract facts':'Open contract facts'}</button>
    {action.error&&<p role="alert">{action.error}</p>}
    {view&&<><JobSignedContract key={view.base.base?.sha256??'new'} {...{api,ctx,job,onFailure}} report={view.base} onChange={open}/>
      {view.facts?.base&&view.base.base?.evidenceRestricted&&<p>To cite this signed source, ask a staff member with access to its private job document.</p>}
      {view.facts&&<><FactJournal key={(view.facts.base?.sha256??'')+'/'+(view.facts.sha256??'')} {...{api,ctx,job,onFailure}} report={view.facts} reload={open}/>
        <WipPerformanceObligations key={(view.facts.base?.sha256??'')+'/'+(view.facts.sha256??'')} {...{api,ctx,job,onFailure}}/>
        <WipPolicyAssignment key={'cutoffs/'+(view.facts.sha256??'')} {...{api,ctx,job,onFailure}}/>
        <WipSignedChanges key={'changes/'+(view.base.base?.sha256??'')} {...{api,ctx,job,onFailure}}/>
        <WipPendingChanges {...{api,ctx,job,onFailure}}/>
        <WipCostSources {...{api,ctx,job,onFailure}}/>
        <button type="button" className="button secondary" onClick={()=>setPolicies(!policies)}>{policies?'Close WIP recognition policies':'Open WIP recognition policies'}</button>
        {policies&&<WipPolicyLibrary initialBranch={job.branchId} {...{api,ctx,scope,onFailure}}/>}</>}</>}
  </section>;
}
export default function ContractFactsWorkspace(props){
  const {ctx,job}=props;if(!['jobs:read','contracts:read'].every(g=>ctx.grants.includes(g)))return null;
  return <Panel key={JSON.stringify([job.id,ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...props}/>;
}
