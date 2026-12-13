import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {acceptanceCommand,acceptancePath,validAcceptanceEvent,validAcceptanceView} from './lib/wip-obligation-acceptance.mjs';
import {authenticObligation} from './lib/wip-obligations.mjs';
import {ObligationEdition} from './WipPerformanceObligations.jsx';
import {authenticBridge} from './lib/wip-price-bridge.mjs';
import {SavedPriceBridge} from './WipApprovedPriceBridge.jsx';
import {signedDollars} from './lib/progress-retainage.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';

const show=n=>n===null?'Unstated':signedDollars(n);
export function AcceptanceFacts({api,ctx,job,onFailure,event:e}){
  const path=acceptancePath(job,e.cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[proof,setProof]=useState(null);
  async function open(signal,k){
    const pin=k==='routing'?e.target:k==='mapping'?e.obligations:e.price,v=await api.request(pin.apiPath,{signal});const obs=v?.event;
    const valid=k==='routing'?await validAcceptanceEvent(obs,job):k==='mapping'?await authenticObligation(obs,job):await authenticBridge(obs,job,e.cutoff);
    if(!valid||!same(eventPin(obs),eventPin(pin)))throw Error('The original acceptance source edition could not be verified.');if(!signal.aborted)setProof({k,e:obs});
  }
  return <section aria-label={'Acceptance evidence edition '+e.revision}><h6>Acceptance evidence edition {e.revision}</h6>
    <p>{e.obligation.code} · {e.obligation.title} · {e.mode==='withdraw'?'Withdrawal':'Customer acceptance'} · Origin cutoff {e.cutoff}</p>
    {e.mode==='observed'&&<p>{e.signer} · Accepted {e.acceptedDate}</p>}<p>{e.reference} · {e.reason}</p><p>{e.decision?e.decision==='verify'?'Verified':'Returned':'Recorded'} by {e.actor} · {e.createdAt}</p>
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={e.evidence} downloadLabel="Download customer acceptance evidence"/>
    {e.price&&<><p>Allocated {signedDollars(e.allocatedCents)} · {e.allocationBasis}</p><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'price'))}>Open acceptance allocation price</button></>}
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'mapping'))}>Open accepted obligation mapping</button>
    {e.target&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,'routing'))}>Open original acceptance observation</button>}
    <p>Acceptance SHA-256 <code>{e.sha256}</code></p>{action.error&&<p role="alert">{action.error}</p>}
    {proof?.k==='routing'&&<AcceptanceFacts {...{api,ctx,job,onFailure}} event={proof.e}/>}
    {proof?.k==='mapping'&&<ObligationEdition {...{api,ctx,job,onFailure}} event={proof.e}/>}
    {proof?.k==='price'&&<SavedPriceBridge {...{api,ctx,job,onFailure}} cutoff={proof.e.cutoff} event={proof.e}/>}</section>;
}
function Observation({api,ctx,job,cutoff,onFailure,r,row,mode,reload,close}){
  const path=acceptancePath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[d,setDraft]=useState({signer:'',acceptedDate:'',reference:'',reason:'',allocate:false,amount:'',basis:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  function submit(evt){evt.preventDefault();const decision=mode==='review'?evt.nativeEvent.submitter?.value:mode;
    action.commit(()=>acceptanceCommand(r,row,decision,d),(v,c)=>{const e=v?.event;return validPin(e)&&e.jobId===job.id&&e.action===c.action&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.reason===c.reason&&
      (mode==='review'?e.target?.sha256===c.targetSha256&&e.decision===c.decision:e.assignment?.sha256===c.assignmentSha256&&e.obligation.code===c.obligationCode&&e.signer===c.signer&&e.acceptedDate===c.acceptedDate&&
        e.mode===c.mode&&e.reference===c.reference&&same(e.evidence,c.evidence)&&e.allocatedCents===c.allocatedCents);},async(_,s)=>{await reload(s);close();},reload);}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{mode==='review'?'Independent acceptance review':mode==='withdraw'?'Withdraw customer acceptance':'Record customer acceptance'} · {row.obligation.code}</legend>
    {mode==='review'?<label>Acceptance review reason<textarea required maxLength={1000} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>:
      <>{mode==='observed'&&<><label>Acceptance signer<input required maxLength={200} value={d.signer} onChange={e=>set('signer',e.target.value)}/></label>
        <label>Customer acceptance date<input type="date" required max={cutoff} value={d.acceptedDate} onChange={e=>set('acceptedDate',e.target.value)}/></label></>}
        <label>Acceptance source reference<input required maxLength={160} value={d.reference} onChange={e=>set('reference',e.target.value)}/></label>
        <label>Acceptance evidence reason<textarea required maxLength={1000} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>
        <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Acceptance evidence"/>
        {mode==='observed'&&r.price&&<label><input type="checkbox" checked={d.allocate} onChange={e=>set('allocate',e.target.checked)}/>Allocate signed price</label>}
        {d.allocate&&<><p>Signed price edition {r.price.revision} · {signedDollars(r.price.closingCents)}</p><label>Accepted allocation amount<input required inputMode="decimal" value={d.amount} onChange={e=>set('amount',e.target.value)}/></label>
          <label>Acceptance allocation basis<textarea required maxLength={1000} value={d.basis} onChange={e=>set('basis',e.target.value)}/></label></>}</>}</fieldset>
    {action.error&&<p role="alert">{action.error}</p>}{mode==='review'?<><button className="button primary" value="verify" disabled={action.busy}>Verify customer acceptance</button>
      <button className="button secondary" value="return" disabled={action.busy}>Return customer acceptance</button></>:<button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact acceptance observation':'Save acceptance observation'}</button>}
    <button type="button" className="text-button" disabled={action.locked} onClick={close}>Cancel acceptance entry</button></form>;
}
const states={missing_assignment:'A saved cutoff assignment is required.',not_applicable:'This assignment uses a different recognition method.',restricted:'Additional source access is required to view these obligations.'};
const allocations={verified:'Verified price allocation',unallocated:'No verified allocation',price_changed:'Prior allocation cites another price edition',restricted:'Allocation evidence restricted'};
export default function WipObligationAcceptances({api,ctx,job,cutoff,onFailure,maxAssignment}){
  const path=acceptancePath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[form,setForm]=useState(null),[n,setN]=useState('1'),[a,setA]=useState('1'),[opened,setOpened]=useState(null);
  async function load(signal,rev){
    const v=await api.request(path+(rev?'?assignmentRevision='+rev:''),{signal});if(!await validAcceptanceView(v,job,cutoff,rev))throw Error('The assigned obligations and recorded customer acceptances could not be verified.');
    if(!signal.aborted){setR(v);setForm(null);setOpened(null);setA(String(v.assignment?.revision??1));setN(String(v.revision||1));}
  }
  async function history(signal,revision,pin){const v=await api.request(path+'/revisions/'+revision,{signal});
    if(v.restricted&&v.event===null){if(!signal.aborted)setOpened({restricted:true});return;}
    if(!await validAcceptanceEvent(v?.event,job)||v.event.revision!==revision||pin&&!same(eventPin(v.event),eventPin(pin)))throw Error('The original customer acceptance event could not be verified.');
    if(!signal.aborted)setOpened({event:v.event});}
  return <section aria-label="Obligation acceptances"><h5>Obligation acceptances</h5><button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(s=>load(s))}>{r?'Refresh obligation acceptances':'Open obligation acceptances'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{r&&<>{r.status!=='ready'&&<p>{states[r.status]}</p>}
      {maxAssignment>1&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>load(s,Number(a)));}}><label>Acceptance assignment edition<input required type="number" min={1} max={maxAssignment} value={a} onChange={e=>setA(e.target.value)}/></label>
        <button className="text-button" disabled={action.locked}>Open acceptance assignment</button></form>}
      {r.status==='ready'&&<><p>Assignment {r.assignment.revision} · {r.policy.name} · Obligation mapping {r.obligations.revision}</p><dl><dt>Signed price</dt><dd>{show(r.totals.signedPriceCents)}</dd>
        <dt>Verified allocated price</dt><dd>{show(r.totals.verifiedAllocatedCents)}</dd><dt>Unallocated signed price</dt><dd>{show(r.totals.unallocatedPriceCents)}</dd></dl>
        {r.items.map(i=>{const o=i.obligation;return <article key={o.code} aria-label={'Acceptance '+o.code}><h6>{o.code} · {o.title}</h6><p>{o.description} · Work {o.workCodes.join(', ')}</p>
          <p>{i.status==='accepted'?'Accepted':i.status==='restricted'?'Acceptance evidence restricted':'Pending customer acceptance'} · {allocations[i.allocationStatus]}{i.allocatedCents!==null&&' · '+signedDollars(i.allocatedCents)}</p>
          {i.active&&<p>Verified customer acceptance · {i.active.signer} · {i.active.acceptedDate} · {i.active.reference}</p>}
          {i.pending&&<p>Awaiting independent review · {i.pending.mode==='withdraw'?'Withdrawal':i.pending.signer} · {i.pending.reference}</p>}
          {[i.active,i.pending].filter(Boolean).map(v=><button className="text-button" key={v.id} type="button" disabled={action.locked} onClick={()=>action.run(s=>history(s,v.revision,v))}>Open acceptance event {v.revision}</button>)}
          {i.canRecord&&!form&&<><button type="button" className="text-button" onClick={()=>setForm({code:o.code,mode:'observed'})}>Record customer acceptance {o.code}</button>
            {i.active&&<button type="button" className="text-button" onClick={()=>setForm({code:o.code,mode:'withdraw'})}>Withdraw acceptance {o.code}</button>}</>}
          {i.canReview&&!form&&i.pending?.actor!==ctx.subject&&<button type="button" className="text-button" onClick={()=>setForm({code:o.code,mode:'review'})}>Review customer acceptance {o.code}</button>}
          {form?.code===o.code&&<Observation key={form.mode} {...{api,ctx,job,cutoff,onFailure,r}} row={i} mode={form.mode} reload={s=>load(s)} close={()=>setForm(null)}/>}</article>;})}</>}
      {r.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>history(s,Number(n)));}}><label>Acceptance event edition<input type="number" min={1} max={r.revision} required value={n} onChange={e=>setN(e.target.value)}/></label>
        <button className="text-button" disabled={action.locked}>Open historical acceptance</button></form>}
      {opened?.restricted&&<p>Access to the private acceptance evidence is required.</p>}{opened?.event&&<AcceptanceFacts {...{api,ctx,job,onFailure}} event={opened.event}/>}</>}</section>;
}
