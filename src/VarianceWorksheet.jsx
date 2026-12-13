import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {validScopeComparison} from './lib/scope-comparison.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {displayReviewReasons} from './lib/claim-scope-discrepancies.mjs';
import WorksheetClarifications from './WorksheetClarifications.jsx';
import {carriedDecisionRequest,dispositions,sameVarianceSources,toggleCarriedDecision,validCarryReport,validWorksheetEvent,worksheetDraft,worksheetStatuses} from './lib/variance-worksheet.mjs';

const delta=cents=>(BigInt(cents)>0n?'+':'')+signedDollars(cents);
const amount=side=>side?signedDollars(side.amountCents)+' · '+side.description:'No line';
function Pins({source}){
  return <p>Carrier {source.carrier.sourceReference} (revision {source.carrier.revision}) · Contractor {source.contractor.sourceReference} (revision {source.contractor.revision})</p>;
}
function Saved({event,historyItem=false}){
  return <details><summary>Revision {event.revision} · {worksheetStatuses[event.status]} · {delta(event.differenceCents)}</summary>
    <Pins source={event}/><p>Recorded {new Date(event.createdAt).toLocaleString()}</p>
    <p>Prepared by {event.preparedBy}{event.status==='approved'?' · Approved by '+event.actor:event.status==='returned'?' · Returned by '+event.actor:''}</p>
    {historyItem&&event.status==='returned'&&<p>Correction requested · {event.returnReason}</p>}
    {event.carryForward&&<section aria-label="Carried worksheet decisions"><p>Carried from approved worksheet revision {event.carryForward.worksheetRevision}</p>
      <ul>{event.carryForward.codes.map(code=><li key={code}>{scopeLineLabel(event.lines.find(l=>l.code===code))}</li>)}</ul>
      <p>Approved worksheet SHA-256 {event.carryForward.worksheetSha256}</p></section>}
    {event.lines.length?<ul>{event.lines.map(l=><li key={l.code}><strong>{scopeLineLabel(l)} · {dispositions[l.disposition]}</strong>
      <div>Carrier {amount(l.carrier)} · Contractor {amount(l.contractor)} · Difference {delta(l.differenceCents)}</div>
      {event.reviewScope==='source_facts'&&<p>Review reasons · {displayReviewReasons(l)}</p>}<p>{l.note}</p></li>)}</ul>:
      <p>{event.reviewScope==='source_facts'?'The compared source facts match.':'All compared line amounts match.'}</p>}
  </details>;
}

export default function VarianceWorksheet({api,ctx,claim,archived,onFailure,generation,onOpenSupplements}){
  const [opened,setOpened]=useState(false),[reload,setReload]=useState(0),[record,setRecord]=useState(null);
  const [draft,setDraft]=useState(null),[history,setHistory]=useState(null),[saving,setSaving]=useState(false);
  const [error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
  const [correction,setCorrection]=useState(null);
  const active=useRef(null),pending=useRef(null);
  const base='/v1/claims/'+encodeURIComponent(claim.id),path=base+'/variance-worksheet',key=reload+'-'+generation;
  const current=record?.key===key?record:null,comparison=current?.comparison,worksheet=current?.worksheet,latest=worksheet?.latest;
  const busy=opened&&!current||saving,write=ctx.grants.includes('claims:write')&&!archived;
  const draftCurrent=draft&&sameVarianceSources(draft,comparison)&&draft.revision===worksheet?.revision&&draft.sha256===(latest?.sha256??null);
  const superseded=worksheet?.superseded||latest&&!sameVarianceSources(latest,comparison);
  const correctionCurrent=correction&&latest?.status==='prepared'&&correction.sha256===latest.sha256&&correction.revision===latest.revision;
  const refresh=()=>{setOpened(true);setReload(n=>n+1);};
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  useEffect(()=>{
    if(!opened)return;
    const ctrl=new AbortController();
    async function load(){
      try{
        const [comparison,worksheet]=await Promise.all([api.request(base+'/scope-comparison',{signal:ctrl.signal}),api.request(path,{signal:ctrl.signal})]);
        if(!validScopeComparison(comparison,claim)||worksheet?.claimId!==claim.id||!Number.isSafeInteger(worksheet.revision)||
          typeof worksheet.superseded!=='boolean'||(worksheet.revision===0?worksheet.latest!==null:
            !validWorksheetEvent(worksheet.latest,claim)||worksheet.latest.revision!==worksheet.revision))throw Error('The worksheet and its source revisions could not be verified.');
        if(!ctrl.signal.aborted)setRecord({key,comparison,worksheet});
      }catch(e){
        if(!ctrl.signal.aborted){setRecord({key,error:e.message});if(e.status===401||e.status===403)onFailure?.(e);}
      }
    }
    load();return ()=>ctrl.abort();
  },[api,base,key,opened]);
  async function action(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setSaving(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setSaving(false);}}
  }
  function submit(type){
    action(async signal=>{
      if(!pending.current){
        const body={action:type,expectedRevision:worksheet.revision,expectedSha256:latest?.sha256??null};
        if(type==='prepare'){
          if(!draftCurrent)throw Error('Refresh the worksheet to review current source revisions.');
          const decisions=draft.lines.map(line=>{
            const note=line.note.trim();
            if(!Object.hasOwn(dispositions,line.disposition)||!note||note.length>500)throw Error('Choose a disposition and enter a note for '+scopeLineLabel(line)+'.');
            return {code:line.code,disposition:line.disposition,note};
          });
          Object.assign(body,{carrierSha256:draft.carrier.sha256,contractorSha256:draft.contractor.sha256,decisions,...carriedDecisionRequest(draft),
            ...(draft.reviewScope?{reviewScope:draft.reviewScope}:{})});
        }else if(type==='return'){
          if(!correctionCurrent)throw Error('Refresh to select the current prepared worksheet.');
          const reason=correction.reason.trim();
          if(!reason||reason.length>500||/\p{Cc}/u.test(reason))throw Error('Enter a single-line correction request of up to 500 characters.');
          body.reason=reason;
        }
        pending.current={body:JSON.stringify(body),requestKey:crypto.randomUUID(),type,revision:worksheet.revision+1};
      }
      const command=pending.current;
      let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen the claim in the current workspace.');
        sending=true;
        const response=await api.request(path,{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.requestKey},body:command.body});
        if(signal.aborted)return;
        if(!validWorksheetEvent(response?.event,claim)||response.event.revision!==command.revision||
          response.event.status!==({prepare:'prepared',approve:'approved',return:'returned'})[command.type])throw Error('Retry to confirm the recorded worksheet revision.');
        pending.current=null;setDraft(null);setCorrection(null);setUncertain(false);setHistory(null);refresh();
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){
          setUncertain(false);pending.current=null;refresh();
          throw Error('The worksheet or its source changed. Review the current revisions before continuing.');
        }
        if(sending&&(!e.status||e.status>=500))setUncertain(true);
        else if(!uncertain)pending.current=null;
        throw e;
      }
    });
  }
  function browse(){
    action(async signal=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||!page.items.every(e=>validWorksheetEvent(e,claim)))throw Error('Worksheet history could not be verified.');
      if(!signal.aborted)setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  function change(code,field,value){setDraft(d=>({...d,lines:d.lines.map(l=>l.code===code?{...l,[field]:value}:l)}));}
  function reviewPrior(){
    action(async signal=>{
      const query=draft.reviewScope==='source_facts'?'?reviewScope=source_facts':'';
      const report=await api.request(path+'/carry-forward'+query,{signal});
      if(!validCarryReport(report,draft))throw Error('The approved worksheet or current sources changed. Refresh the worksheet.');
      if(!signal.aborted)setDraft(d=>d&&d.revision===draft.revision&&sameVarianceSources(d,draft)?{...d,carryOptions:report}:d);
    });
  }
  return <section className="card padded" aria-label="Claim variance worksheet"><h3>Claim variance worksheet</h3>
    <button className="button secondary" disabled={busy||uncertain} onClick={refresh}>{opened?'Refresh worksheet':'Open variance worksheet'}</button>
    {busy&&<p role="status">Loading worksheet…</p>}{(error||current?.error)&&<p role="alert">{error||current.error}</p>}
    {worksheet&&<>
      {latest?<><Saved event={latest}/>{superseded&&<p role="status">The saved worksheet uses earlier source revisions.</p>}</>:<p>No worksheet has been prepared.</p>}
      {latest?.status==='approved'&&!superseded&&ctx.grants.includes('supplements:read')&&latest.lines.some(l=>l.disposition==='pursue_supplement'&&BigInt(l.differenceCents)>0n)&&
        <p><button type="button" className="text-button" onClick={onOpenSupplements}>Open claim supplements</button> to link approved lines to a draft.</p>}
      {latest&&!history&&<button className="button secondary" disabled={busy} onClick={browse}>View worksheet history</button>}
      {history&&<section aria-label="Saved worksheet revisions"><h4>Saved worksheet revisions</h4>{history.items.map(e=><Saved key={e.sha256} event={e} historyItem/>)}
        {history.nextBeforeRevision&&<button disabled={busy} className="button secondary" onClick={browse}>Load earlier worksheet revisions</button>}</section>}
      {!(comparison.carrier&&comparison.contractor)?<p>Enter both a carrier estimate and a contractor scope to prepare a worksheet.</p>:
        write&&!draft&&!uncertain&&!correction&&<button className="button secondary" disabled={busy} onClick={()=>setDraft(worksheetDraft(comparison,worksheet,latest,true))}>
          {latest?'Revise variance worksheet':'Prepare variance worksheet'}</button>}
      {latest?.status==='prepared'&&!superseded&&<p>Awaiting independent approval.</p>}
      {latest?.status==='returned'&&<p>Correction requested · {latest.returnReason}</p>}
      {write&&!draft&&!uncertain&&!correction&&latest?.status==='prepared'&&!superseded&&ctx.subject!==latest.preparedBy&&
        <button className="button primary" disabled={busy} onClick={()=>submit('approve')}>Approve variance worksheet</button>}
      {write&&!draft&&!uncertain&&!correction&&latest?.status==='prepared'&&ctx.subject!==latest.preparedBy&&
        <button type="button" className="button secondary" disabled={busy} onClick={()=>setCorrection({revision:latest.revision,sha256:latest.sha256,reason:''})}>Return worksheet for correction</button>}
      <WorksheetClarifications key={key} {...{api,ctx,claim,archived,onFailure}}/>
    </>}
    {correction&&<form className="protected-form" onSubmit={e=>{e.preventDefault();submit('return');}}><fieldset disabled={busy||uncertain}>
      <legend>Return worksheet revision {correction.revision}</legend>
      <label>Correction request<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
      {!correctionCurrent&&!busy&&<p>The selected revision changed. Cancel this request and review the current worksheet.</p>}
      <button className="button primary" disabled={!correctionCurrent||!correction.reason.trim()}>Confirm worksheet return</button>
      <button type="button" className="text-button" onClick={()=>setCorrection(null)}>Cancel correction request</button>
    </fieldset></form>}
    {draft&&<form className="protected-form" onSubmit={e=>{e.preventDefault();submit('prepare');}}>
      <Pins source={draft}/>
      <fieldset disabled={busy||!draftCurrent||uncertain}><legend>Line decisions</legend>
        <label><input type="checkbox" checked={draft.reviewScope==='source_facts'}
          onChange={e=>setDraft(worksheetDraft(comparison,worksheet,draft,e.target.checked))}/> Include source discrepancies at equal amounts</label>
        {!draft.carryOptions&&draft.revision>0&&<button type="button" className="button secondary" onClick={reviewPrior}>Review prior approved decisions</button>}
        {draft.carryOptions&&<section aria-label="Prior approved worksheet"><h4>Prior approved worksheet</h4>
          {draft.carryOptions.approved?<><p>Approved revision {draft.carryOptions.approved.revision}</p>
            {draft.carryOptions.eligible.map(option=>{
              const label=scopeLineLabel(draft.lines.find(l=>l.code===option.code));
              return <div key={option.code}><label><input type="checkbox" aria-label={'Carry approved decision for '+label}
                checked={Boolean(draft.carryManual?.some(l=>l.code===option.code))}
                onChange={e=>{const selected=e.target.checked;setDraft(d=>toggleCarriedDecision(d,option.code,selected));}}/>
                Carry approved decision for {label}</label><p>{dispositions[option.disposition]} · {option.note}</p></div>;
            })}
            {!draft.carryOptions.eligible.length&&<p>No prior decisions qualify for this worksheet.</p>}
            {draft.carryOptions.unavailable.map(l=><p key={l.code}>{scopeLineLabel(draft.lines.find(current=>current.code===l.code)??l)} · {l.reason==='source_changed'?'Source facts changed':'Outside current review'}</p>)}
          </>:<p>No approved worksheet is available.</p>}</section>}
        {!draft.lines.length&&<p>{draft.reviewScope==='source_facts'?'The compared source facts match.':'All line amounts match.'} Submit the worksheet for independent approval.</p>}
        {draft.lines.map(line=><fieldset key={line.code} disabled={draft.carryManual?.some(l=>l.code===line.code)}><legend>{scopeLineLabel(line)}</legend>
          <p>Carrier {amount(line.carrier)} · Contractor {amount(line.contractor)} · Difference {delta(line.differenceCents)}</p>
          {draft.reviewScope==='source_facts'&&<p>Review reasons · {displayReviewReasons(line)}</p>}
          <label>Disposition<select required value={line.disposition} onChange={e=>change(line.code,'disposition',e.target.value)}>
            <option value="">Choose a disposition</option>{Object.entries(dispositions).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
          <label>Review note<textarea required maxLength={500} value={line.note} onChange={e=>change(line.code,'note',e.target.value)}/></label>
        </fieldset>)}
      </fieldset>
      {current&&comparison&&worksheet&&!draftCurrent&&!uncertain&&<><p>Your draft uses an earlier revision. Review prior approved decisions against the current sources.</p>
        <button type="button" className="button secondary" disabled={busy} onClick={()=>setDraft(worksheetDraft(comparison,worksheet,draft))}>Review draft against current sources</button></>}
      {draftCurrent&&!uncertain&&<button className="button primary" disabled={busy}>Submit worksheet for review</button>}
      {!uncertain&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Discard worksheet draft</button>}
    </form>}
    {uncertain&&<button className="button primary" disabled={saving} onClick={()=>submit(pending.current.type)}>Retry exact worksheet save</button>}
  </section>;
}
