import React,{useState} from 'react';
import {PositionEdition} from './WipContractPosition.jsx';
import {validPositionEvent} from './lib/wip-contract-position.mjs';
import {rollforwardCommand,rollforwardEffects,rollforwardMoves,rollforwardPath,validRollforward,validRollforwardView} from './lib/wip-period-rollforward.mjs';
import {eventPin,same,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
const amounts=n=>n===null?'Unavailable for this method':signedDollars(n);
function RollforwardFacts({api,ctx,job,cutoff,onFailure,basis:v}){
  const path=rollforwardPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[proof,setProof]=useState(null);
  async function open(s,side){const edge=v[side],r=await api.request(edge.position.apiPath,{signal:s}),e=r.event;
    if(r.restricted&&e===null){if(!s.aborted)setProof({restricted:true});return;}
    if(!await validPositionEvent(e,job,edge.cutoff)||e.decision!=='accept'||!same(eventPin(e),eventPin(edge.position))||e.candidate.method!==edge.method||
      !['earnedCents','grossBilledCents','retainedIncludedCents','positionCents'].every(k=>e.candidate.amounts[k]===edge[k])||!same(edge.price,e.candidate.earned.price)||
      !same(edge.forecast,e.candidate.earned.forecast)||!same(edge.measurement,e.candidate.earned.measurement))throw Error('The original accepted position differs from this period bridge.');if(!s.aborted)setProof({side,e});}
  return <><p>{v.kind==='opening_anchor'?'Opening anchor':'Period movement'} · {v.opening.cutoff} to {v.closing.cutoff}</p>
    <dl>{['opening','closing'].map(side=><React.Fragment key={side}><dt>{side==='opening'?'Opening accepted position':'Closing accepted position'}</dt><dd>{amounts(v[side].positionCents)}</dd></React.Fragment>)}</dl>
    <table><caption>Movement from accepted opening to closing position</caption><thead><tr><th>Effect</th><th>Signed amount</th></tr></thead>
      <tbody>{Object.entries(rollforwardEffects).map(([k,l])=><tr key={k}><th scope="row">{l}</th><td>{amounts(v.effects[k])}</td></tr>)}</tbody></table>
    <details><summary>Source changes for the period</summary><table><caption>Changes in the original source amounts</caption><thead><tr><th>Source amount</th><th>Opening</th><th>Closing</th><th>Change</th></tr></thead>
      <tbody>{Object.entries(rollforwardMoves).map(([k,l])=><tr key={k}><th scope="row">{l}</th><td>{amounts(v.opening[k])}</td><td>{amounts(v.closing[k])}</td><td>{amounts(v.movements[k])}</td></tr>)}</tbody></table></details>
    {['opening','closing'].map(side=><button key={side} className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>open(s,side))}>Open {side} position source</button>)}
    {op.error&&<p role="alert">{op.error}</p>}{proof?.restricted&&<p>The original accepted position requires additional source access.</p>}
    {proof?.e&&<section aria-label={'Rollforward '+proof.side+' source'}><PositionEdition {...{api,ctx,job,onFailure}} cutoff={proof.e.cutoff} event={proof.e}/></section>}</>;
}
export function RollforwardEdition({api,ctx,job,cutoff,onFailure,event:e}){
  return <article aria-label={'Period rollforward edition '+e.revision}><h6>Period rollforward edition {e.revision}</h6><p>{e.actor} · {e.createdAt}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{e.reason}</p><RollforwardFacts {...{api,ctx,job,cutoff,onFailure}} basis={e.candidate}/><p>Rollforward SHA-256 <code>{e.sha256}</code></p></article>;
}
export default function WipPeriodRollforward({api,ctx,job,cutoff,onFailure}){
  const path=rollforwardPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[reason,setReason]=useState(''),[n,setN]=useState('1'),[old,setOld]=useState(null);
  async function load(s){const v=await api.request(path,{signal:s});if(!await validRollforwardView(v,job,cutoff))throw Error('The accepted positions and the effects that bridge them could not be verified.');
    if(!s.aborted){setR(v);setReason('');setN(String(v.revision||1));setOld(null);}}
  async function history(s){const rev=Number(n),v=await api.request(path+'/revisions/'+rev,{signal:s});if(!(v.restricted&&v.event===null)&&(!await validRollforward(v.event,job,cutoff)||v.event.revision!==rev))throw Error('The original rollforward edition and its sources could not be verified.');
    if(!s.aborted)setOld(v);}
  function save(evt){evt.preventDefault();op.commit(()=>rollforwardCommand(r,reason),(v,c)=>{const e=v.event;return validPin(e)&&e.action===c.action&&e.jobId===job.id&&e.cutoff===cutoff&&e.revision===c.expectedRevision+1&&
    e.previousSha256===c.expectedSha256&&e.candidate?.sha256===c.candidateSha256&&e.reason===c.reason;},(_,s)=>load(s),load);}
  return <section aria-label="Period rollforward"><h6>Period rollforward</h6><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(load)}>{r?'Refresh period rollforward':'Open period rollforward'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<>{r.candidate?<section aria-label="Current period rollforward"><RollforwardFacts key={r.candidate.sha256} {...{api,ctx,job,cutoff,onFailure}} basis={r.candidate}/></section>:<p>Current accepted positions with accessible price, measurement and billing sources are required.</p>}
      {r.latest&&!r.sourceCurrent&&<p>The accepted opening or closing source has changed since this edition was saved.</p>}{r.canSave&&<form className="protected-form" onSubmit={save}>
        <label>Rollforward reason<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="button primary" disabled={op.busy}>Save period rollforward</button></form>}
      {r.latest&&<RollforwardEdition {...{api,ctx,job,cutoff,onFailure}} event={r.latest}/>} {r.latestRestricted&&<p>Additional access is required to inspect the saved period rollforward.</p>}
      {r.revision>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();op.run(history);}}><label>Rollforward edition<input type="number" min={1} max={r.revision} required value={n} onChange={e=>setN(e.target.value)}/></label><button className="text-button" disabled={op.locked}>Open historical rollforward</button></form>}
      {old?.restricted&&<p>The original sources require additional access.</p>}{old?.event&&<section aria-label="Historical period rollforward"><RollforwardEdition {...{api,ctx,job,cutoff,onFailure}} event={old.event}/></section>}</>}</section>;
}
