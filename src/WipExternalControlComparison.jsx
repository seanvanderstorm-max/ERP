import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {PositionEdition} from './WipContractPosition.jsx';
import {controlAmounts,controlCommand,controlPath,signConventions,validControlEvent,validControlView} from './lib/wip-external-control-comparison.mjs';
import {validPositionEvent} from './lib/wip-contract-position.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {signedDollarsToCents} from './lib/supplement-format.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import WipReconcilingItems from './WipReconcilingItems.jsx';
const blank=cutoff=>({sourceSystem:'QuickBooks',accountReference:'',reportReference:'',throughDate:cutoff,reportDate:'',signConvention:'',amount:'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
function Figures({amounts:a,raw}){
  return <dl><dt>RoofUs position</dt><dd>{signedDollars(a.roofUsPositionCents)}</dd><dt>External amount as reported</dt><dd>{signedDollars(raw)}</dd>
    <dt>External amount on RoofUs basis</dt><dd>{signedDollars(a.normalizedExternalCents)}</dd><dt>Difference from external control</dt><dd>{signedDollars(a.differenceCents)}</dd></dl>;
}
export function ControlEdition({api,ctx,job,cutoff,onFailure,event:e}){
  const path=controlPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[source,setSource]=useState(null),c=e.control;
  async function open(s,original){
    const p=original?e.target:e.position,v=await api.request(p.apiPath,{signal:s}),event=v.event;
    if(v.restricted&&event===null){if(!s.aborted)setSource({restricted:true});return;}
    const valid=original?await validControlEvent(event,job,cutoff)&&event.action==='record_external_control'&&same(event.control,c):
      await validPositionEvent(event,job,cutoff)&&event.decision==='accept'&&event.candidate.amounts.positionCents===e.amounts.roofUsPositionCents;
    if(!valid||!same(eventPin(event),eventPin(p)))throw Error('The audited control source differs from the retained edition.');if(!s.aborted)setSource({original,event});
  }
  return <article aria-label={'External control edition '+e.revision}><h6>External control edition {e.revision}</h6><p>{c.sourceSystem} · {c.accountReference} · {c.reportReference}</p>
    <p>USD · Through {c.throughDate} · Report dated {c.reportDate} · {signConventions[c.signConvention]}</p><Figures amounts={e.amounts} raw={c.externalCents}/>
    <p>{e.decision==='accept'?'Accepted':e.decision==='return'?'Returned':'Recorded'} · {e.actor} · {e.createdAt}</p><p style={{whiteSpace:'pre-wrap'}}>{e.reason}</p>
    <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={c.evidence} downloadLabel="Download external control evidence"/>
    <button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,false))}>Open control position source</button>
    {e.target&&<button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,true))}>Open original control observation</button>}
    {op.error&&<p role="alert">{op.error}</p>}{source?.restricted&&<p>Additional source access is required.</p>}
    {source?.event&&(source.original?<ControlEdition {...{api,ctx,job,cutoff,onFailure}} event={source.event}/>:<section aria-label="External control position source"><PositionEdition {...{api,ctx,job,cutoff,onFailure}} event={source.event}/></section>)}
    <p>Control SHA-256 <code>{e.sha256}</code></p></article>;
}
export default function WipExternalControlComparison({api,ctx,job,cutoff,onFailure}){
  const path=controlPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[d,setDraft]=useState(()=>blank(cutoff)),[n,setN]=useState('1'),[old,setOld]=useState(null);
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  async function load(s){const v=await api.request(path,{signal:s});if(!await validControlView(v,job,cutoff))throw Error('The external accounting amounts and their accepted contract position could not be verified.');
    if(!s.aborted){setR(v);setDraft(blank(cutoff));setN(String(v.revision||1));setOld(null);}}
  async function history(s,rev){const v=await api.request(path+'/revisions/'+rev,{signal:s});if(!(v.restricted&&v.event===null)&&(!await validControlEvent(v.event,job,cutoff)||v.event.revision!==rev))throw Error('The original control observation could not be verified.');if(!s.aborted)setOld(v);}
  function save(evt){evt.preventDefault();const mode=evt.nativeEvent.submitter?.value;op.commit(()=>controlCommand(r,d,mode,promiseDay()),(v,c)=>{const e=v.event;
    return validPin(e)&&e.action===c.action&&e.jobId===job.id&&e.cutoff===cutoff&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&e.reason===c.reason&&
      (mode==='record'?e.position?.sha256===c.positionSha256&&['sourceSystem','accountReference','reportReference','throughDate','reportDate','currency','externalCents','signConvention','evidence'].every(k=>same(e.control[k],c[k])):e.target?.sha256===c.targetSha256&&e.decision===c.decision);},(_,s)=>load(s),load);}
  let raw=null,preview=null;try{raw=signedDollarsToCents(d.amount.trim());preview=r?.position?controlAmounts(r.positionCents,raw,d.signConvention):null;}catch{}
  return <section aria-label="External control comparison"><h6>External control comparison</h6><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(load)}>{r?'Refresh external control comparison':'Open external control comparison'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<>{r.position?<p>Accepted position edition {r.position.revision} · {signedDollars(r.positionCents)} · Underbilling is positive on the RoofUs basis.</p>:<p>A current independently accepted contract position is required.</p>}
      <WipReconcilingItems {...{api,ctx,job,cutoff,onFailure}}/>
      {r.canRecord&&<form className="protected-form" onSubmit={save}><fieldset disabled={op.locked}><legend>Dated external accounting control</legend>
        {[['sourceSystem','Control source system',100],['accountReference','Control account reference',160],['reportReference','Control report reference',200]].map(([k,l,m])=><label key={k}>{l}<input required maxLength={m} value={d[k]} onChange={e=>set(k,e.target.value)}/></label>)}
        <label>Control through date<input type="date" required min={cutoff} max={cutoff} value={d.throughDate} onChange={e=>set('throughDate',e.target.value)}/></label>
        <label>Control report date<input type="date" required min={cutoff} max={promiseDay()} value={d.reportDate} onChange={e=>set('reportDate',e.target.value)}/></label>
        <label>Control sign convention<select required aria-label="Control sign convention" value={d.signConvention} onChange={e=>set('signConvention',e.target.value)}><option value="">Choose the external convention</option>{Object.entries(signConventions).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
        <label>External control amount<input required inputMode="decimal" value={d.amount} onChange={e=>set('amount',e.target.value)}/></label>
        <label>Control source reason<textarea required maxLength={1000} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>
        <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="External control evidence"/></fieldset>{preview&&<section aria-label="External control preview"><Figures amounts={preview} raw={raw}/></section>}<button className="button primary" value="record" disabled={op.busy}>Save external control</button></form>}
      {r.pending&&<section aria-label="Pending external control"><ControlEdition {...{api,ctx,job,cutoff,onFailure}} event={r.pending}/></section>}
      {r.canReview&&<form className="protected-form" onSubmit={save}><label>Control review reason<textarea required maxLength={1000} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>
        {r.canAccept&&<button className="button primary" value="accept" disabled={op.busy}>Accept external control</button>}<button className="button secondary" value="return" disabled={op.busy}>Return external control</button></form>}
      {r.accepted&&<section aria-label="Accepted external control"><ControlEdition {...{api,ctx,job,cutoff,onFailure}} event={r.accepted}/></section>}
      {r.latest?.decision==='return'&&<p>Latest control returned · {r.latest.reason}</p>}{r.revision>0&&<form className="protected-form" onSubmit={evt=>{evt.preventDefault();op.run(s=>history(s,Number(n)));}}>
        <label>Control edition<input type="number" required min={1} max={r.revision} value={n} onChange={e=>setN(e.target.value)}/></label><button className="text-button" disabled={op.locked}>Open historical control</button></form>}
      {old?.restricted&&<p>Access to the original position or control evidence is required.</p>}{old?.event&&<section aria-label="Historical external control"><ControlEdition {...{api,ctx,job,cutoff,onFailure}} event={old.event}/></section>}</>}</section>;
}
