import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {CostReports,SavedCostInventory} from './WipCostInventory.jsx';
import {actualInventory,costLabel} from './lib/wip-cost-inventory.mjs';
import {cutoffCostPath,cutoffStatuses,validCutoffPage} from './lib/wip-cutoff-costs.mjs';
import {validDueDate} from './lib/claim-worksheet-questions.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export default function WipCostCutoffExceptions({api,ctx,job,cutoff,onFailure}){
  const path=cutoffCostPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[through,setThrough]=useState(promiseDay),[view,setView]=useState(null),[trail,setTrail]=useState([null]),[saved,setSaved]=useState(null);
  async function load(signal,cursors){
    if(!validDueDate(through)||through<cutoff||through>promiseDay())throw Error('Choose an accounting date from the cutoff through today.');
    const after=cursors.at(-1),q=new URLSearchParams({throughDate:through,limit:'25'});if(after)q.set('afterKey',after);
    const r=await api.request(path+'?'+q,{signal});if(!validCutoffPage(r,job,cutoff,through,after,25))throw Error('The cutoff cost sources and accounting periods could not be verified.');
    if(!signal.aborted){setView(r);setTrail(cursors);setSaved(null);}
  }
  function openSaved(row){
    action.run(async signal=>{const p=row.selectedInCutoff.inventory,r=await api.request(p.apiPath,{signal});
      if(!await actualInventory(r?.event,job,cutoff)||!same(eventPin(r.event),eventPin(p))||!r.event.items.some(g=>g.key===row.key&&g.source.amountCents===row.selectedInCutoff.amountCents))throw Error('The original selected cost could not be verified for this cutoff.');
      if(!signal.aborted)setSaved(r.event);
    });
  }
  const t=view?.totals;
  return <section aria-label="Cost cutoff exceptions"><h6>Cost cutoff exceptions</h6>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>load(s,[null]));}}><label>Look for costs through<input type="date" required min={cutoff} max={promiseDay()} value={through}
      disabled={action.locked} onChange={e=>{setThrough(e.target.value);setView(null);setSaved(null);}}/></label><button className="button secondary" disabled={action.locked}>Review cost cutoff exceptions</button></form>
    {action.error&&<p role="alert">{action.error}</p>}{view&&<>
      <p>Accounting cutoff {cutoff} · Later costs through {view.throughDate}</p>
      {(view.scope.external==='restricted'||view.scope.native==='restricted')&&<p>Some source reports require additional access.</p>}
      <dl><dt>Earlier-service external costs</dt><dd>{signedDollars(t.externallyRecordedCents)}</dd><dt>Earlier-service RoofUs costs</dt><dd>{signedDollars(t.nativeOnlyCents)}</dd></dl>
      <p>Earlier service · {t.earlierServiceCount} · Service date unknown · {t.unknownServiceDateCount} · Conflicting evidence · {t.conflictingEvidenceCount}</p>
      {view.items.length?<table><caption>Costs recorded after cutoff</caption><thead><tr><th>Invoice line</th><th>Review</th><th>Service period</th><th>Accounting period</th><th>Source amount</th><th>Evidence</th></tr></thead>
        <tbody>{view.items.map(v=>{const first=v.source??v.reports[0];return <tr key={v.key}><th scope="row">{first.vendorName} · {costLabel(first)}</th><td>{cutoffStatuses[v.status]}<p>{v.reason}</p></td>
          <td>{v.servicePeriod??'Undetermined'}<p>{v.serviceDate??'Date not established'}</p></td><td>{v.accountingPeriod??'Undetermined'}<p>{v.accountingDate??'See source reports'}</p></td>
          <td>{v.amountCents===null?'Unresolved':signedDollars(v.amountCents)}<p>{v.bookStatus==='externally_recorded'?'External accounting record':v.bookStatus==='unconfirmed'?'External posting unconfirmed':''}</p></td>
          <td><CostReports {...{api,ctx,job,onFailure}} cutoff={view.throughDate} group={v}/>{v.selectedInCutoff&&<><p>Previously selected · {signedDollars(v.selectedInCutoff.amountCents)}</p>
            <button type="button" className="text-button" disabled={action.locked} onClick={()=>openSaved(v)}>Open original inventory {v.selectedInCutoff.inventory.revision}</button></>}</td></tr>;})}</tbody></table>:
        <p>No cutoff cost exceptions in the available source reports for these dates.</p>}
      {(trail.length>1||view.nextAfterKey)&&<nav aria-label="Cost cutoff exception pages"><button type="button" className="text-button" disabled={action.locked||trail.length<2}
        onClick={()=>action.run(s=>load(s,trail.slice(0,-1)))}>Previous cutoff exceptions</button><button type="button" className="text-button" disabled={action.locked||!view.nextAfterKey}
        onClick={()=>action.run(s=>load(s,[...trail,view.nextAfterKey]))}>Next cutoff exceptions</button></nav>}
      {saved&&<SavedCostInventory {...{api,ctx,job,cutoff,onFailure}} event={saved}/>}</>}</section>;
}
