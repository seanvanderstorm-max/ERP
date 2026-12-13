import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {SignedEvidenceSource} from './AmendmentBase.jsx';
import {CostSourceFacts} from './WipCostSources.jsx';
import {actualCost,actualInventory,candidatePage,costCategoryName,costKinds,costLabel,inventoryPath,selectionCommand,verifiedCostRow} from './lib/wip-cost-inventory.mjs';
import {handoffReportHash} from './lib/retained-report-hash.mjs';
import {digest,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {signedCents} from './lib/wip-price-bridge.mjs';
import WipStoredMaterialCosts from './WipStoredMaterialCosts.jsx';
import WipCostCutoffExceptions from './WipCostCutoffExceptions.jsx';

const sourceName=s=>s.sourceKind==='native_cost'?'RoofUs accepted cost':s.sourceSystem;
export async function readCost(api,job,cutoff,s,signal){
  if(!verifiedCostRow(s,job,cutoff))throw Error('The selected cost row could not be verified.');
  const r=await api.request(s.apiPath,{signal});
  if(s.sourceKind==='external_cost'){
    const e=r?.event;if(!await actualCost(e,job)||e.status!=='verified'||e.sourceId!==s.sourceId||e.revision!==s.revision||e.sha256!==s.sha256||
      ['category','amountCents','accountingDate','serviceDate','vendorName','reference','lineReference','evidenceKind','sourceSystem','accountReference'].some(k=>e.data[k]!==s[k]))throw Error('The verified accounting source differs from the selected cost.');
    return {event:e};
  }
  const evidence=r?.evidence;if(!same(r?.source,s)||!evidence||!Array.isArray(evidence.documents)||!Array.isArray(evidence.operationalDates))throw Error('The accepted RoofUs cost does not match the selected invoice line.');
  const {sha256,...data}=r.source;if(await handoffReportHash({data,evidence})!==sha256)throw Error('The accepted invoice line evidence could not be verified.');
  return {source:s,evidence};
}
export function CostEvidence({api,ctx,job,proof}){
  const s=proof.source,e=proof.evidence;
  return <section aria-label="Original cost source evidence"><h6>Original cost source evidence</h6>{proof.event?<CostSourceFacts {...{api,ctx,job}} event={proof.event}/>:
    <><p>{s.vendorName} · {costLabel(s)} · {signedDollars(s.amountCents)} · {costCategoryName(s.category)}</p>
      <p>RoofUs accepted {costKinds[s.evidenceKind]} · Accounting date {s.accountingDate} · Service date {s.serviceDate??'not stated'} · Delivery date {s.deliveryDate??'not stated'}</p>
      <p>Prepared by {e.preparedBy} · Reviewed by {e.reviewedBy} · {e.reviewedAt} · {e.reviewNote}</p>
      <p>External ledger posting unconfirmed · Disputed amount {signedDollars(s.disputedCents)}</p><p>{s.description}</p>
      <dl>{Object.entries(e.components).map(([k,v])=><React.Fragment key={k}><dt>{{baseCents:'Base amount',taxCents:'Tax',freightCents:'Freight',discountCents:'Discount'}[k]??k}</dt><dd>{signedDollars(v)}</dd></React.Fragment>)}</dl>
      {e.operationalDates.map(v=><p key={v.versionId}>{v.kind==='receipt'?'Receipt':'Field report'} · {v.date} · <code>{v.sha256}</code></p>)}
      {e.documents.map(d=><SignedEvidenceSource key={d.versionId} {...{api,ctx}} jobId={job.id} link={{...d,kind:'job_document'}} downloadLabel={'Download cost document '+(d.filename??d.versionId)}/>)}
      <p>Cost source SHA-256 <code>{s.sha256}</code></p></>}</section>;
}
export function CostReports({api,ctx,job,cutoff,group:g,onFailure}){
  const path=inventoryPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[expanded,setExpanded]=useState(false),[proof,setProof]=useState(null);
  const first=g.source??g.reports[0];
  async function open(signal,s){const r=await readCost(api,job,cutoff,s,signal);if(!signal.aborted)setProof(r);}
  return <><button type="button" className="text-button" onClick={()=>setExpanded(v=>!v)}>{expanded?'Close':'Inspect'} reports {costLabel(first)}</button>
    {expanded&&<section aria-label={'Cost reports '+costLabel(first)}>{g.reason&&<p>{g.reason}</p>}<ul>{g.reports.map(s=><li key={s.apiPath}><button type="button" className="text-button" disabled={action.locked}
      onClick={()=>action.run(signal=>open(signal,s))}>{s.sourceKind==='native_cost'?'Open native cost evidence ':'Open cost evidence '+s.sourceSystem+' · '}{costLabel(s)}</button>
      <p>{sourceName(s)} · {s.accountReference} · {s.vendorName} · {costCategoryName(s.category)} · {signedDollars(s.amountCents)} · Accounting date {s.accountingDate}</p>
      <p>{s.sourceKind==='native_cost'?'External ledger posting unconfirmed':'Externally recorded cost evidence'} · Service date {s.serviceDate??'not stated'}</p></li>)}</ul>
      {action.error&&<p role="alert">{action.error}</p>}{proof&&<CostEvidence {...{api,ctx,job,proof}}/>}</section>}</>;
}
export function SavedCostInventory({api,ctx,job,cutoff,event:e,onFailure}){
  return <section aria-label={'Saved cost inventory edition '+e.revision}><h6>Saved cost inventory edition {e.revision}</h6>
    <p>Selected cost total · {signedDollars(e.totalCents)} · {e.items.length} cost lines</p>
    {e.items.map(g=><div key={g.key}><strong>{g.source.vendorName} · {costLabel(g.source)} · {signedDollars(g.source.amountCents)}</strong>
      <CostReports {...{api,ctx,job,cutoff,onFailure}} group={g}/></div>)}{e.reason&&<p>Revision reason · {e.reason}</p>}
    <p>Recorded by {e.actor} · Assignment {e.assignment.revision} · <code>{e.sha256}</code></p></section>;
}
function InventoryEditor({api,ctx,job,cutoff,report:r,reload,onFailure}){
  const path=inventoryPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null);
  const [selected,setSelected]=useState(()=>new Map((r.latest?.items??[]).map(g=>[g.key,g]))),[reason,setReason]=useState('');
  function choose(g,checked){setSelected(prev=>{const next=new Map(prev);if(checked)next.set(g.key,g);else next.delete(g.key);return next;});}
  async function browse(signal,more){
    const after=more?page.nextAfterKey:null,q=new URLSearchParams({limit:'25'});if(after)q.set('afterKey',after);
    const res=await api.request(path+'/candidates?'+q,{signal});if(!candidatePage(res,job,cutoff,after))throw Error('The dated cost candidates and source reports could not be verified.');
    if(!signal.aborted)setPage(prev=>({...res,items:[...(more?prev.items:[]),...res.items]}));
  }
  function submit(e){e.preventDefault();action.commit(()=>selectionCommand(r,selected,reason),(resp,c)=>{
    const v=resp?.event;return validPin(v)&&v.jobId===job.id&&v.cutoff===cutoff&&v.revision===c.expectedRevision+1&&v.previousSha256===c.expectedSha256&&v.action===c.action&&v.assignment?.sha256===c.assignmentSha256&&
      v.items?.length===c.selections.length&&v.items.every(g=>selected.get(g.key)?.source.sha256===g.source.sha256);
  },(_,s)=>reload(s),reload);}
  const total=[...selected.values()].reduce((sum,g)=>sum+BigInt(g.source.amountCents),0n);
  return <section aria-label="Inventory source selection"><button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(s=>browse(s,false))}>{page?'Refresh available cost sources':'Browse available cost sources'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<>{(page.scope.external==='restricted'||page.scope.native==='restricted')&&<p>Additional source permissions are required to see all reported costs.</p>}
      {!page.items.length&&<p>No verified source lines through this accounting cutoff.</p>}
      <ul>{page.items.map(g=>{const s=g.source??g.reports[0],prior=selected.get(g.key),outdated=Boolean(prior)&&prior.source.sha256!==s.sha256;return <li key={g.key}>
        {r.canSave&&g.status==='available'?<label><input type="checkbox" aria-label={'Select cost '+costLabel(s)} disabled={action.locked}
          checked={Boolean(prior)&&!outdated} onChange={e=>choose(g,e.target.checked)}/>Select cost {costLabel(s)}</label>:<strong>{costLabel(s)}</strong>}
        <p>{s.vendorName} · {sourceName(s)} · {g.status==='conflict'?'Amounts or identifying facts conflict':signedDollars(s.amountCents)} · {g.reports.length} source reports</p>
        {outdated&&<p>The retained selection uses an earlier verified edition. Select the current report to replace it.</p>}
        <CostReports {...{api,ctx,job,cutoff,onFailure}} group={g}/></li>;})}</ul>
      {page.nextAfterKey&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,true))}>Load more available cost sources</button>}
      {r.canSave&&<form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>Selected cost lines</legend>
        <p>Selected total · {signedDollars(String(total))} · {selected.size} lines</p>
        <ul>{[...selected.values()].map(g=><li key={g.key}>{g.source.vendorName} · {costLabel(g.source)} · {signedDollars(g.source.amountCents)}{' '}
          <button className="text-button" type="button" onClick={()=>choose(g,false)}>Remove selected cost {costLabel(g.source)}</button></li>)}</ul>
        {r.revision>0&&<label>Cost inventory revision reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact inventory selection':'Save job cost inventory'}</button></form>}</>}</section>;
}
export default function WipCostInventory({api,ctx,job,cutoff,onFailure}){
  const path=inventoryPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[n,setN]=useState('1'),[old,setOld]=useState(null);
  async function open(signal){
    const v=await api.request(path,{signal});if(v?.jobId!==job.id||v.cutoff!==cutoff||v.financialEffect!=='none'||typeof v.canSave!=='boolean'||typeof v.latestRestricted!=='boolean'||
      !Number.isSafeInteger(v.revision)||v.revision<0||(v.revision===0?v.sha256!==null:!digest(v.sha256))||v.latestRestricted&&v.latest!==null||
      !v.latestRestricted&&Boolean(v.revision)!==Boolean(v.latest)||v.assignment!==null&&!validPin(v.assignment)||v.latest!==null&&(!await actualInventory(v.latest,job,cutoff)||v.latest.sha256!==v.sha256||v.latest.revision!==v.revision)||
      v.latestSummary!=null&&(!validPin(v.latestSummary)||!signedCents(v.latestSummary.totalCents))||v.canSave&&!v.assignment)throw Error('The saved job cost inventory could not be verified.');
    if(!signal.aborted){setR(v);setOld(null);setN(String(v.revision||1));}
  }
  async function historical(signal){
    const rev=Number(n);if(!Number.isSafeInteger(rev)||rev<1||rev>r.revision)throw Error('Choose a saved cost inventory edition.');
    const v=await api.request(path+'/revisions/'+rev,{signal});
    if(v.restricted){if(v.event!==null||v.summary!==null&&(!validPin(v.summary)||v.summary.revision!==rev||!signedCents(v.summary.totalCents)))throw Error('The restricted cost inventory could not be verified.');}
    else if(!await actualInventory(v?.event,job,cutoff)||v.event.revision!==rev)throw Error('The historical cost inventory could not be verified.');
    if(!signal.aborted)setOld(v);
  }
  return <section aria-label="Job cost inventory"><h5>Job cost inventory</h5><button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(open)}>{r?'Refresh job cost inventory':'Open job cost inventory'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<>
      {!r.assignment&&<p>Saving a cost inventory requires a visible policy assignment at this cutoff.</p>}
      <WipStoredMaterialCosts {...{api,ctx,job,cutoff,onFailure}}/>
      <WipCostCutoffExceptions {...{api,ctx,job,cutoff,onFailure}}/>
      <InventoryEditor key={(r.sha256??'')+'/'+(r.assignment?.sha256??'')} {...{api,ctx,job,cutoff,onFailure}} report={r} reload={open}/>
      {r.latest&&<SavedCostInventory {...{api,ctx,job,cutoff,onFailure}} event={r.latest}/>}
      {r.latestRestricted&&<p>Access to the retained cost sources is restricted. {r.latestSummary&&'Saved selected cost total '+signedDollars(r.latestSummary.totalCents)}</p>}
      {r.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(historical);}}><label>Cost inventory edition to open<input type="number" min={1} max={r.revision} required value={n}
        onChange={e=>{setN(e.target.value);setOld(null);}}/></label><button className="text-button" disabled={action.locked}>Open cost inventory edition</button></form>}
      {old&&<section aria-label="Historical job cost inventory">{old.event?<SavedCostInventory {...{api,ctx,job,cutoff,onFailure}} event={old.event}/>:
        <p>Private source access required. {old.summary&&'Saved selected cost total '+signedDollars(old.summary.totalCents)}</p>}</section>}</>}</section>;
}
