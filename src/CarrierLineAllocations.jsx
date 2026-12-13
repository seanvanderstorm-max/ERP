import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {allocationDraft,allocationKey,allocationLabel,allocationRequest,allocationTotals,buckets,draftAllocationLines,
  validAllocationEvent,validAllocationReport} from './lib/carrier-line-allocations.mjs';

function SavedAllocation({event,over}){
  return <article aria-label={'Allocation revision '+event.revision}><h6>Allocation revision {event.revision}</h6>
    <p>{event.note}</p><p>Recorded by {event.actor} · {new Date(event.createdAt).toLocaleString()}</p>
    <div className="bulk-preview-scroll"><table><caption>Carrier line allocation amounts</caption>
      <thead><tr><th scope="col">Submitted line</th>{over&&<th scope="col">Submitted face</th>}<th scope="col">Requested</th>
        {Object.entries(buckets).map(([k,v])=><th scope="col" key={k}>{v}</th>)}</tr></thead>
      <tbody>{event.lines.map(l=><tr key={allocationKey(l)}><th scope="row">{allocationLabel(l)}</th>
        {over&&<td>{signedDollars(l.sourceCents)}</td>}<td>{signedDollars(l.requestedCents)}</td>
        {Object.keys(buckets).map(k=><td key={k}>{signedDollars(l[k])}</td>)}</tr>)}</tbody>
      <tfoot><tr><th scope="row">Total</th>{over&&<td>{signedDollars(String(event.lines.reduce((sum,l)=>sum+BigInt(l.sourceCents),0n)))}</td>}
        <td>{signedDollars(event.totals.requestedCents)}</td>{Object.keys(buckets).map(k=><td key={k}>{signedDollars(event.totals[k])}</td>)}</tr></tfoot>
    </table></div>
  </article>;
}
export default function CarrierLineAllocations({api,ctx,path,decision,write,onFailure}){
  const endpoint=path+'/line-allocations',query='?determinationRevision='+decision.revision;
  const [report,setReport]=useState(null),[draft,setDraft]=useState(null),[history,setHistory]=useState(null),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null),locked=busy||uncertain;
  useEffect(()=>()=>{active.current?.abort();},[api,endpoint,decision.sha256]);
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(err){if(!ctrl.signal.aborted){setError(err.message);if(err.status===401||err.status===403)onFailure?.(err);}}
    finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  async function load(signal){
    const data=await api.request(endpoint+query,{signal});
    if(!validAllocationReport(data,decision))throw Error('The submitted lines could not be verified against this determination.');
    if(!signal.aborted){setReport(data);setHistory(null);}
  }
  function browse(){
    run(async signal=>{
      const before=history?.nextBeforeRevision??null;
      const page=await api.request(endpoint+'/history'+query+(before?'&beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||page.items.length>25||!page.items.every(e=>validAllocationEvent(e,report))||
        page.nextBeforeRevision!==null&&page.nextBeforeRevision!==page.items.at(-1)?.revision||
        !before&&page.items[0]?.sha256!==report.sha256)throw Error('Refresh the allocations to verify their current history.');
      let prior=before??report.revision+1;
      for(const event of page.items){if(event.revision!==prior-1)throw Error('The allocation history changed. Refresh before continuing.');prior=event.revision;}
      if(!signal.aborted)setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  function save(){
    run(async signal=>{
      if(!pending.current){const command=allocationRequest(report,draft);pending.current={key:crypto.randomUUID(),revision:report.revision+1,body:JSON.stringify(command)};}
      const command=pending.current;let sent=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen the claim in the current workspace.');
        sent=true;
        const response=await api.request(endpoint,{method:'POST',signal,body:command.body,headers:{'content-type':'application/json',
          'x-csrf-token':session.csrfToken,'idempotency-key':command.key}});
        if(response?.event?.revision!==command.revision||!validAllocationEvent(response.event,report))throw Error('Retry to confirm the saved allocation.');
      }catch(err){
        if(signal.aborted)return;
        if(err.status===409){pending.current=null;setUncertain(false);await load(signal);
          throw Error('The allocation or determination changed. Review the refreshed record before entering a revision.');}
        if(sent&&(!err.status||err.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;
        throw err;
      }
      if(signal.aborted)return;
      pending.current=null;setUncertain(false);setDraft(null);await load(signal);
    });
  }
  function setAmount(index,field,value){
    setDraft(d=>({...d,lines:d.lines.map((l,i)=>i===index?{...l,[field]:value}:l)}));
  }
  let entered=null;
  if(draft)try{entered=allocationTotals(draftAllocationLines(draft));}catch{/* Partial decimal inputs stay editable. */}
  const over=report?.coverageStatus==='over_requested',canEdit=report?.currentDetermination&&write,stale=draft&&draft.base!==report?.sha256;
  return <section aria-label="Carrier determination line allocations"><h6>Carrier determination line allocations</h6>
    <button type="button" className="button secondary" disabled={locked} onClick={()=>run(load)}>{report?'Refresh line allocations':'Open line allocations'}</button>
    {busy&&<p role="status">Loading line allocations…</p>}{error&&<p role="alert">{error}</p>}
    {report&&<>
      <p>Determination revision {decision.revision} · Submitted request {signedDollars(decision.requestedCents)} · Carrier approved {signedDollars(decision.approvedCents)}</p>
      {over&&<p>Submitted line amounts exceed the request. Allocate up to each face amount so the combined portions match the submitted request.</p>}
      {report.latest?<SavedAllocation event={report.latest} over={over}/>:<p>No line allocations have been recorded for this decision.</p>}
      {report.latest&&!history&&<button type="button" disabled={locked} className="button secondary" onClick={browse}>View allocation history</button>}
      {history&&<section aria-label="Allocation history"><h6>Allocation history</h6>{history.items.map(e=><SavedAllocation key={e.sha256} event={e} over={over}/>)}
        {history.nextBeforeRevision&&<button type="button" className="text-button" disabled={locked} onClick={browse}>Load earlier allocations</button>}</section>}
      {canEdit&&!draft&&<button type="button" className="button secondary" disabled={locked}
        onClick={()=>setDraft({...allocationDraft(report),base:report.sha256})}>{report.latest?'Revise line allocations':'Prepare line allocations'}</button>}
      {draft&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save();}}>
        <fieldset disabled={locked||stale||!canEdit}><legend>Allocate carrier decision amounts</legend>
          {draft.lines.map((l,index)=><fieldset key={allocationKey(l)}><legend>{allocationLabel(l)}</legend>
            <p>{l.description} · Submitted face {signedDollars(l.requestedCents)}</p>
            {Object.entries(buckets).map(([key,label])=><label key={key}>{label}<input inputMode="decimal" placeholder="0.00"
              aria-label={label+' '+allocationLabel(l)} value={l[key]} onChange={e=>setAmount(index,key,e.target.value)}/></label>)}
          </fieldset>)}
          {entered&&<p>Allocated request {signedDollars(entered.requestedCents)} · Approved {signedDollars(entered.approvedCents)} · Denied {signedDollars(entered.deniedCents)} · Unresolved {signedDollars(entered.unresolvedCents)}</p>}
          <label>Allocation evidence note<input required maxLength={500} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
          <button className="button primary">Save line allocations</button>
        </fieldset>
        {(stale||!canEdit)&&<p>The reviewed determination or allocations changed. Cancel this entry to review the saved record.</p>}
        {!uncertain&&<button type="button" disabled={busy} className="text-button" onClick={()=>setDraft(null)}>Cancel line allocations</button>}
      </form>}
    </>}
    {uncertain&&<button type="button" disabled={busy} className="button secondary" onClick={save}>Retry exact line allocation</button>}
  </section>;
}
