import React,{useEffect,useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const items=[
 ['pilot_scope','Pilot company, branch and team','Name the approved Texas entity, pilot branch, participants and the records included in the first run.'],
 ['accounting_authority','Accounting authority and record ownership','Record the fresh-start ledger decision and who owns new records. QuickBooks is optional; existing AccuLynx records remain there until their ownership is explicitly assigned.'],
 ['operating_policies','Operating baselines and approval policies','Record the agreed measure definitions, cutoffs, pricing/tax assumptions and who may approve each workflow.'],
 ['scanner_qualification','Independent real-engine scanner qualification and monitoring','Review evidence for the actual hosted scanner engine, host isolation and capacity, signature updates and freshness, clean/detection/error fixtures, scan limits, alerting and recovery. A passing runtime check alone does not establish this qualification.']
];
const empty=()=>Object.fromEntries(items.map(([key])=>[key,{approved:false,evidenceRef:''}]));
const normalizeChecklist=value=>Object.fromEntries(items.map(([key])=>{const row=value?.[key];return [key,{approved:row?.approved===true,
 evidenceRef:typeof row?.evidenceRef==='string'?row.evidenceRef:''}]}));
function Panel({api,ctx,onFailure,branchId}){
 const path='/v1/company-start/'+branchId+'/pilot-authorization';
 const state=useSingleResult(api,path,r=>{
  if(r.branchId!==branchId||!Array.isArray(r.items)||typeof r.authorized!=='boolean'||typeof r.authorizationExpired!=='boolean'||
   r.authorizationExpiresAt!==null&&(typeof r.authorizationExpiresAt!=='string'||!Number.isFinite(Date.parse(r.authorizationExpiresAt)))||
   typeof r.scannerRuntimeVerified!=='boolean'||r.realEngineQualificationRequired!==true||
   !['available','unavailable','unconfigured'].includes(r.scannerStatus)||r.scannerIdentitySha256!==null&&
   (typeof r.scannerIdentitySha256!=='string'||!/^[a-f0-9]{64}$/.test(r.scannerIdentitySha256)))throw Error('Company data authorization could not be verified.');
  return [r];
 },onFailure);
 const result=state.items[0],event=result?.event,prepared=event?.facts?.status==='prepared';
 const [checklist,setChecklist]=useState(empty),[note,setNote]=useState(''),[decision,setDecision]=useState('');
 const eventRevision=event?.revision??0;
 const preparerSubject=prepared?event?.actor:event?.facts?.preparedBy;
 const reviewerSubject=prepared?null:event?.actor;
 const identityLabel=subject=>subject===ctx.subject?'you':subject?'a different authorized member':'identity unavailable';
 const reviewerAttribution=reviewerSubject===ctx.subject?'reviewed by you':`reviewed by ${identityLabel(reviewerSubject)}`;
 const attribution=prepared?`prepared by ${identityLabel(preparerSubject)}`:
  `prepared by ${identityLabel(preparerSubject)} · ${reviewerAttribution}`;
 useEffect(()=>{if(event){setChecklist(normalizeChecklist(event.facts.checklist));setNote('');setDecision('');}},[eventRevision]);
 const op=useAmendmentAction({api,ctx,path,onFailure});
 const canPrepare=ctx.grants.includes('finance:entity')&&ctx.grants.includes('finance:write');
 const canReview=ctx.grants.includes('finance:entity')&&ctx.grants.includes('finance:review')&&event?.actor!==ctx.subject;
 function commit(action){
  op.commit(()=>action==='prepare'?{action,revision:event?.revision??0,requestId:crypto.randomUUID(),note,checklist}:
   {action,revision:event.revision,requestId:crypto.randomUUID(),note,decision,preparedSha256:event.sha256},
   r=>action==='prepare'?r.kind==='pilot_company_data_authorization'&&r.facts.status==='prepared':r.kind==='pilot_company_data_authorization'&&r.facts.status===decision,
   state.retry,state.retry);
 }
 const incomplete=items.some(([key])=>!checklist[key]?.approved||!checklist[key]?.evidenceRef.trim());
 const scannerReady=result?.scannerRuntimeVerified===true;
 return <details className="pilot-authorization">
  <summary>Company data authorization</summary>
  {state.error?<p role="status">{state.error} <button type="button" onClick={state.retry}>Retry authorization check</button></p>:!result?<p role="status">Loading company data authorization…</p>:<>
   <p role="status" aria-live="polite">{result.authorized?<>Approved for the scoped company-data pilot{result.authorizationExpiresAt&&<> · expires <time dateTime={result.authorizationExpiresAt}>{new Date(result.authorizationExpiresAt).toLocaleDateString('en-US',{timeZone:'America/Chicago'})}</time></>}</>:'Blocked · company records cannot be used in the pilot yet'}</p>
   <p>{result.authorized?'Company and rehearsal pilot preparations may use company records only while this scoped approval remains current.':'Company and rehearsal pilot preparations read current branch records, so both stay blocked until this review is approved.'}</p>
   {event?.facts?.status==='approved'&&!result.authorized&&<p>{result.authorizationExpired?'This approval expired'+(result.authorizationExpiresAt?' on '+new Date(result.authorizationExpiresAt).toLocaleDateString('en-US',{timeZone:'America/Chicago'}):'')+'. Prepare and review a new authorization.':'The prior approval is no longer current. The scanner, signer permissions, approval checklist or review terms may have changed. Prepare and review the authorization again.'}</p>}
   <p>Company-data approval expires 30 days after independent review. Renewal requires a fresh preparation and second-person decision.</p>
   <p>Document scanner · {result.scannerStatus==='available'?(result.scannerRuntimeVerified?'Available; runtime checks passed':'Available, but its runtime identity could not be verified'):
    result.scannerStatus==='unconfigured'?'Not configured':'Unavailable'}. Company-data approval needs a live runtime check and the same scanner identity at preparation, review, and use. Independent real-engine qualification and monitoring must be documented and reviewed in the checklist; a runtime check alone is not production qualification.</p>
   {result.scannerRuntimeVerified&&<p>Runtime scanner identity · SHA-256 {result.scannerIdentitySha256}</p>}
   {event&&<p>Latest decision · {event.facts.status} · Edition {event.revision} · {attribution}</p>}
   {prepared&&canReview&&<section aria-label="Prepared checklist for independent review">
    <h3>Prepared scope and evidence for independent review</h3>
    {items.map(([key,label])=><div className="pilot-authorization-item" key={key}>
     <strong>{label}</strong>
     <p>{checklist[key]?.approved?'Prepared as approved':'Not approved'}</p>
     <p>Evidence reference · {checklist[key]?.evidenceRef||'None supplied'}</p>
    </div>)}
    <p>Scanner at preparation · {event.facts.scannerStatus==='available'?'Runtime checks passed':'Not available'} · {event.facts.scannerIdentitySha256?'SHA-256 '+event.facts.scannerIdentitySha256:'No verified runtime identity'}</p>
   </section>}
   {canPrepare&&<fieldset disabled={op.locked||!!prepared}>
    <legend>Four approvals required before company records can be used</legend>
    {items.map(([key,label,help])=><section className="pilot-authorization-item" key={key}>
     <strong>{label}</strong><p>{help}</p>
     <label><input type="checkbox" checked={checklist[key].approved} onChange={e=>setChecklist(v=>({...v,[key]:{...v[key],approved:e.target.checked}}))}/> Approved</label>
     <label>Private evidence reference<input placeholder="Reference only; do not enter customer details" value={checklist[key].evidenceRef} onChange={e=>setChecklist(v=>({...v,[key]:{...v[key],evidenceRef:e.target.value}}))} maxLength={240}/></label>
    </section>)}
    <label>Preparation note<textarea value={note} onChange={e=>setNote(e.target.value)}/></label>
   </fieldset>}
   {canPrepare&&<button type="button" disabled={op.busy||!note.trim()||items.some(([key])=>checklist[key].approved&&!checklist[key].evidenceRef.trim())} onClick={()=>commit('prepare')}>Prepare authorization for review</button>}
   {prepared&&canReview&&<fieldset disabled={op.locked}>
    <legend>Independent review</legend>
    <label>Decision<select aria-required="true" value={decision} onChange={e=>setDecision(e.target.value)}><option value="" disabled>Choose a decision</option><option value="approved">Approve scoped company-data use</option><option value="changes_requested">Request changes</option><option value="deferred">Defer</option></select></label>
    <label>Review note<textarea value={note} onChange={e=>setNote(e.target.value)}/></label>
   </fieldset>}
   {prepared&&canReview&&<button type="button" disabled={op.busy||!note.trim()||!decision||decision==='approved'&&(incomplete||!scannerReady)} onClick={()=>commit('review')}>Record independent decision</button>}
   {prepared&&!canReview&&<p>A different authorized finance reviewer must approve this edition.</p>}
   {prepared&&canReview&&decision==='approved'&&!scannerReady&&<p>Approval is disabled until a live scanner passes its runtime checks and has an identity-bound qualification.</p>}
   {op.error&&<p role="alert">{op.error}</p>}
  </>}
 </details>;
}
export default function PilotAuthorization(props){return <Panel {...props}/>;}
