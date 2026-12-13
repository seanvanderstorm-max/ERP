import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {linkTotal,validWorksheetLinks,validWorksheetLinkEvent,validLinkReversal} from './lib/worksheet-supplement-links.mjs';

function LinkRecord({item,canCorrect,busy,onCorrect}){
  const {event,supplementSuperseded,worksheetSuperseded,reversal}=item;
  return <details><summary>Link {event.revision} · {signedDollars(event.coveredCents)} · {event.lines.map(scopeLineLabel).join(', ')}</summary>
    <p>Supplement revision {event.supplement.revision}{supplementSuperseded?' (superseded)':''} · Worksheet revision {event.worksheet.revision}{worksheetSuperseded?' (superseded)':''}</p>
    <ul>{event.lines.map(l=><li key={l.code}><strong>{scopeLineLabel(l)} · {signedDollars(l.differenceCents)}</strong> · {l.note}</li>)}</ul>
    {reversal?<><p><strong>Correction {reversal.correctionRevision} · Released {signedDollars(reversal.coveredCents)}</strong></p>
      <p>{reversal.reason}</p><p>Recorded {new Date(reversal.createdAt).toLocaleString()} · {reversal.actor}</p></>:
      canCorrect&&<button className="button secondary" disabled={busy} onClick={()=>onCorrect(event)}>Correct this link</button>}
  </details>;
}
export default function WorksheetSupplementLinks({api,ctx,claim,job,supplement,onFailure,onChooseSupplement,onLinkSaved}){
  const [report,setReport]=useState(null),[selected,setSelected]=useState([]),[history,setHistory]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
  const [conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);
  const [original,setOriginal]=useState(null),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[released,setReleased]=useState(false);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  if(!['jobs:read','claims:read','supplements:read'].every(g=>ctx.grants.includes(g)))return null;
  const path='/v1/supplements/'+encodeURIComponent(supplement.id)+'/worksheet-links';
  const write=ctx.grants.includes('supplements:write')&&job.state!=='archived';
  const lines=report?.eligibleLines??[],total=linkTotal(lines.filter(l=>selected.includes(l.code)));
  const within=report&&BigInt(total)>0n&&BigInt(total)<=BigInt(report.remainingCents);
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function refresh(signal){
    const r=await api.request(path,{signal});
    if(!validWorksheetLinks(r,claim,supplement))throw Error('The supplement and worksheet could not be verified.');
    if(!signal.aborted){setReport(r);setSelected([]);setHistory(null);setConflict(false);setOriginal(null);setReason('');setConfirm(false);}
  }
  async function historyPage(signal,before){
    const page=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
    if(!Array.isArray(page?.items)||!page.items.every(item=>validWorksheetLinkEvent(item?.event,claim,supplement)&&
      typeof item.worksheetSuperseded==='boolean'&&typeof item.supplementSuperseded==='boolean'&&
      (item.reversal===null||validLinkReversal(item.reversal,item.event,claim,supplement))))throw Error('The linked worksheet history could not be verified.');
    return page;
  }
  function save(reversing=false){
    run(async signal=>{
      if(!pending.current){
        if(conflict||!report)return;
        const body={expectedRevision:report.revision,supplementRevision:report.supplement.revision,supplementSha256:report.supplement.sha256};
        if(reversing){
          if(!original||!confirm||!reason.trim())throw Error('Enter a reason and confirm the original link.');
          Object.assign(body,{expectedCorrectionRevision:report.correctionRevision,linkId:original.id,linkSha256:original.sha256,reason:reason.trim()});
        }else{
          if(!within||!selected.length||original)return;
          Object.assign(body,{worksheetRevision:report.worksheet.revision,worksheetSha256:report.worksheet.sha256,codes:[...selected].sort()});
        }
        pending.current={body:JSON.stringify(body),key:crypto.randomUUID(),revision:(reversing?report.correctionRevision:report.revision)+1,
          original:reversing?original:null};
      }
      const command=pending.current;
      let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen the supplement in the current workspace.');
        sending=true;
        const result=await api.request(path+(command.original?'/reversals':''),{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.key},body:command.body});
        if(signal.aborted)return;
        const event=result?.event,valid=command.original?validLinkReversal(event,command.original,claim,supplement)&&event.correctionRevision===command.revision:
          validWorksheetLinkEvent(event,claim,supplement)&&event.revision===command.revision;
        if(!valid)throw Error('Retry the same action to verify the saved result.');
        pending.current=null;setUncertain(false);setReleased(Boolean(command.original));
        onLinkSaved?.();
        setSuccess(command.original?'Released '+signedDollars(event.coveredCents)+' from link '+command.original.revision+'.':
          'Linked '+signedDollars(event.coveredCents)+' of approved lines.');
        setSelected([]);setReport(null);setHistory(null);
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){pending.current=null;setConflict(true);setUncertain(false);throw Error('The worksheet, supplement or available lines changed. Refresh and review the current amounts.');}
        if(sending&&(!e.status||e.status>=500))setUncertain(true);
        else if(!uncertain)pending.current=null;
        throw e;
      }
      await refresh(signal);
      if(command.original){const page=await historyPage(signal);if(!signal.aborted)setHistory(page);}
    });
  }
  function browse(){
    run(async signal=>{
      const page=await historyPage(signal,history?.nextBeforeRevision);
      if(!signal.aborted)setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  return <section className="card padded" aria-label="Supplement worksheet links"><h4>Approved worksheet lines</h4>
    <button className="button secondary" disabled={busy||uncertain} onClick={()=>run(refresh)}>{report?'Refresh worksheet links':'Open worksheet links'}</button>
    {error&&<p role="alert">{error}</p>}{success&&<p role="status">{success}</p>}
    {released&&onChooseSupplement&&<button className="button secondary" disabled={busy||uncertain} onClick={onChooseSupplement}>Choose another claim supplement</button>}
    {busy&&<p role="status">Loading worksheet links…</p>}
    {report&&<>
      <p>Requested {signedDollars(report.supplement.requestedCents)} · Currently linked {signedDollars(report.linkedCents)} · Remaining {signedDollars(report.remainingCents)}</p>
      {BigInt(report.remainingCents)<0n&&<p>The historical links exceed this revised supplement amount.</p>}
      {report.worksheet&&<p>Worksheet revision {report.worksheet.revision} · {report.worksheet.status}{report.worksheet.superseded?' · superseded':''}</p>}
      {report.supplement.status!=='draft'?<p>New links require a draft supplement.</p>:
        !report.worksheet||report.worksheet.status!=='approved'||report.worksheet.superseded?<p>Approve a worksheet for the current estimate and contractor scope to link lines.</p>:
        !lines.length?<p>No unlinked positive lines marked for supplement remain on this worksheet.</p>:<>
          <p>Eligible unlinked lines <strong>{signedDollars(linkTotal(lines))}</strong></p>
          <fieldset disabled={!write||busy||conflict||uncertain||Boolean(original)}><legend>Choose lines to link</legend>
            {lines.map(l=><label key={l.code}><input type="checkbox" checked={selected.includes(l.code)}
              onChange={e=>setSelected(codes=>e.target.checked?[...codes,l.code]:codes.filter(c=>c!==l.code))}/>
              {scopeLineLabel(l)} · {signedDollars(l.differenceCents)} · {l.note}</label>)}
          </fieldset>
          {write&&<><p>Selected {signedDollars(total)}</p>
            {selected.length>0&&!within&&<p role="status">The selected amount exceeds the remaining draft amount.</p>}
            <button className="button primary" disabled={busy||conflict||!within||uncertain||Boolean(original)} onClick={()=>save()}>Link selected lines to supplement</button></>}
        </>}
      {report.revision>0&&!history&&<button className="button secondary" disabled={busy} onClick={browse}>View linked line history</button>}
      {history&&<section aria-label="Linked line history"><h5>Linked line history</h5>{history.items.map(item=><LinkRecord key={item.event.sha256} item={item}
        canCorrect={write&&report.supplement.status==='draft'} busy={busy||uncertain||conflict||Boolean(original)} onCorrect={event=>{
          setOriginal(event);setReason('');setConfirm(false);setSelected([]);setSuccess('');setReleased(false);}}/>)}
        {history.nextBeforeRevision&&<button className="button secondary" disabled={busy} onClick={browse}>Load earlier links</button>}</section>}
      {original&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save(true);}}>
        <fieldset disabled={busy||uncertain||conflict}><legend>Correct original worksheet link</legend>
          <p>Link {original.revision} · {original.supplement.title} (revision {original.supplement.revision}) · Worksheet revision {original.worksheet.revision}</p>
          <ul>{original.lines.map(l=><li key={l.code}>{scopeLineLabel(l)} · {signedDollars(l.differenceCents)}</li>)}</ul>
          <label>Reason for correction<textarea required autoFocus maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false);}}/></label>
          <label><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>
            Confirm release of {signedDollars(original.coveredCents)} from link {original.revision}</label>
          <button className="button primary" disabled={!confirm||!reason.trim()}>Confirm link correction</button>
          <button type="button" className="text-button" onClick={()=>setOriginal(null)}>Cancel correction</button>
        </fieldset></form>}
    </>}
    {uncertain&&<button className="button primary" disabled={busy} onClick={()=>save()}>{pending.current?.original?'Retry exact link correction':'Retry exact worksheet link'}</button>}
  </section>;
}
