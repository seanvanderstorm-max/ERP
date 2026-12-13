import React,{useState} from 'react';
import {ApplicationFacts} from './CollectionApplications.jsx';
import {candidateKey,canReadApplications,same,validApplicationCandidates} from './lib/collection-applications.mjs';
import {receiptMatchCommand} from './lib/depreciation-receipt-matches.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
const blank=()=>({action:'match_decision_receipt',decisionId:'',decisionSha256:null,source:null,amount:'',sourceReference:''});
export function ReceiptMatchFacts({match:m}){
  return <><p>{m.status==='recorded'?'Matched':'Voided'} {signedDollars(m.amountCents)} · {m.sourceReference} · {m.actor}</p><ApplicationFacts item={m.application}/>
    {m.voided&&<p>Correction · {m.voided.reason} · {m.voided.sourceReference} · {m.voided.actor}</p>}</>;
}
export default function DepreciationReceiptMatches({api,ctx,claim,path,report,reload,onFailure,focusDecisionId}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),state=report.receiptMatches,decisions=new Map(report.carrierDecisions.items.map(v=>[v.decisionId,v]));
  const [draft,setDraft]=useState(()=>{const b=state.byDecision.find(v=>v.decisionId===focusDecisionId&&v.remainingCents!=='0');
    return b?{...blank(),decisionId:b.decisionId,decisionSha256:b.decision.sha256}:blank();}),[kind,setKind]=useState('external'),[page,setPage]=useState(null),[key,setKey]=useState(''),[correction,setCorrection]=useState(null);
  const selected=page?.items.find(c=>candidateKey(c)===key),balance=state.byDecision.find(b=>b.decisionId===draft.decisionId);
  async function browse(signal,more=false){
    const cursor=more?page.nextCursor:null,q=new URLSearchParams({kind,limit:'25'});if(cursor)q.set('after',cursor);
    const r=await api.request('/v1/claims/'+encodeURIComponent(claim.id)+'/collection-applications/candidates?'+q,{signal});
    if(!validApplicationCandidates(r,kind,cursor))throw Error('The approved collection applications page could not be verified.');
    const items=more?[...page.items,...r.items]:r.items;if(new Set(items.map(candidateKey)).size!==items.length)throw Error('Refresh the application list before selecting this receipt.');
    if(!signal.aborted){setPage({...r,items});if(!more){setKey('');setDraft(d=>({...d,source:null}));}}
  }
  async function refresh(signal){setCorrection(null);setDraft(blank());setKey('');setPage(null);await reload(signal);}
  function save(e,form){
    e.preventDefault();action.commit(()=>receiptMatchCommand(report,form,selected),(r,cmd)=>{
      const v=r?.event;if(!validDepreciationEvent(v,claim)||v.action!==cmd.action||v.fileId!==report.file.fileId||v.revision!==cmd.expectedRevision+1||v.previousSha256!==cmd.expectedSha256)return false;
      const d=v.data;return cmd.action==='void_decision_match'?['matchId','matchSha256','reason','sourceReference'].every(k=>d[k]===cmd[k]):
        d.decisionId===cmd.decisionId&&d.decision.sha256===cmd.decisionSha256&&same(cmd.source,d.source)&&d.amountCents===cmd.amountCents&&d.sourceReference===cmd.sourceReference;
    },async(_,signal)=>refresh(signal),refresh);
  }
  return <section aria-label="Depreciation receipt matches"><h4>Depreciation receipt matches</h4>
    {state.byDecision.map(b=><p key={b.decisionId}>{decisions.get(b.decisionId).carrierReference} · Approved {signedDollars(b.approvedCents)} · Matched {signedDollars(b.matchedCents)} · Remaining approval {signedDollars(b.remainingCents)}</p>)}
    {action.error&&<p role="alert">{action.error}</p>}
    {report.canManageReceiptMatches&&canReadApplications(ctx)&&state.byDecision.some(b=>b.remainingCents!=='0')&&!correction&&<form className="protected-form" onSubmit={e=>save(e,draft)}><fieldset disabled={action.locked}>
      <legend>Link an existing carrier receipt application</legend>
      <label>Carrier approval to match<select required aria-label="Carrier approval to match" value={draft.decisionId} onChange={e=>{
        const b=state.byDecision.find(v=>v.decisionId===e.target.value);setDraft({...draft,decisionId:e.target.value,decisionSha256:b?.decision.sha256??null});}}>
        <option value="">Select carrier approval</option>{state.byDecision.filter(b=>b.remainingCents!=='0').map(b=><option key={b.decisionId} value={b.decisionId}>{decisions.get(b.decisionId).carrierReference} · {signedDollars(b.remainingCents)}</option>)}</select></label>
      <label>Application source<select aria-label="Application source" value={kind} onChange={e=>{setKind(e.target.value);setPage(null);setKey('');setDraft({...draft,source:null});}}>
        <option value="external">Verified external accounting applications</option><option value="roofus">RoofUs accepted accounting preparations</option></select></label>
      <button className="text-button" type="button" onClick={()=>action.run(s=>browse(s))}>{page?'Refresh receipt applications':'Browse receipt applications'}</button>
      {page&&<><label>Receipt application to match<select required aria-label="Receipt application to match" value={key} onChange={e=>{
        const v=page.items.find(c=>candidateKey(c)===e.target.value);setKey(e.target.value);setDraft({...draft,source:v?.source??null});}}>
        <option value="">Select receipt application</option>{page.items.map(c=><option key={candidateKey(c)} value={candidateKey(c)} disabled={c.availableCents==='0'}>
          {c.applicationReference} · {c.receiptReference} · Invoice {c.invoiceReference} · {signedDollars(c.availableCents)} available{c.availabilityIssue?' · Funding references need reconciliation':''}</option>)}</select></label>
        {page.nextCursor&&<button type="button" className="text-button" onClick={()=>action.run(s=>browse(s,true))}>Load more receipt applications</button>}
        {!page.items.length&&<p>No eligible carrier receipt applications on this page.</p>}</>}
      {selected&&<><ApplicationFacts item={selected}/><p>Available application {signedDollars(selected.availableCents)}</p></>}
      {balance&&<p>Selected approval remaining {signedDollars(balance.remainingCents)}</p>}
      <label>Receipt match amount<input required inputMode="decimal" value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
      <label>Receipt match source<input required maxLength={200} value={draft.sourceReference} onChange={e=>setDraft({...draft,sourceReference:e.target.value})}/></label>
    </fieldset><button className="button primary" disabled={action.busy||!selected||!balance}>{action.uncertain?'Retry exact receipt match':'Save depreciation receipt match'}</button></form>}
    {state.items.map(m=><article key={m.matchId} aria-label={'Receipt match '+m.application.applicationReference+' '+decisions.get(m.decisionId).carrierReference}>
      <h5>{decisions.get(m.decisionId).carrierReference} · {m.application.applicationReference}</h5><ReceiptMatchFacts match={m}/>
      {m.status==='recorded'&&report.canManageReceiptMatches&&!correction&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection({action:'void_decision_match',matchId:m.matchId,matchSha256:m.event.sha256,reason:'',sourceReference:''})}>Void depreciation receipt match</button>}
      {correction?.matchId===m.matchId&&<form className="protected-form" onSubmit={e=>save(e,correction)}><fieldset disabled={action.locked}><legend>Correct receipt match</legend>
        <label>Receipt match void reason<input required maxLength={500} value={correction.reason} onChange={e=>setCorrection({...correction,reason:e.target.value})}/></label>
        <label>Receipt match void source<input required maxLength={200} value={correction.sourceReference} onChange={e=>setCorrection({...correction,sourceReference:e.target.value})}/></label></fieldset>
        <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact match correction':'Confirm receipt match void'}</button>
        <button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection(null)}>Cancel match correction</button></form>}
    </article>)}
  </section>;
}
