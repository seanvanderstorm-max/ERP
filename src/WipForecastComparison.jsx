import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {forecastEffects,forecastRange,verifiedForecastComparison} from './lib/wip-forecast-comparison.mjs';
import {forecastPath,validForecast} from './lib/wip-forecast.mjs';
import {costCategories} from './lib/wip-cost-inventory.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {ForecastFacts} from './WipWorkpaperForecast.jsx';

function Effect({row,col}){
  return <>{signedDollars(row.effects[col])}<div>Eligible {signedDollars(row.eligibleEffects[col])}</div></>;
}
export default function WipForecastComparison({api,ctx,job,cutoff,onFailure,maxRevision}){
  const path=forecastPath(job,cutoff)+'/compare',action=useAmendmentAction({api,ctx,path,onFailure}),[from,setFrom]=useState('1'),[to,setTo]=useState(String(maxRevision)),[r,setR]=useState(null),[opened,setOpened]=useState(null);
  async function compare(signal){
    const range=forecastRange(from,to,maxRevision),q=new URLSearchParams({fromRevision:String(range.from),toRevision:String(range.to)});
    const v=await api.request(path+'?'+q,{signal});if(!await verifiedForecastComparison(v,job,cutoff,range))throw Error('The forecast comparison and its source totals could not be verified.');
    if(!signal.aborted){setR(v);setOpened(null);}
  }
  async function original(signal,pin){
    const v=await api.request(pin.apiPath,{signal});if(!await validForecast(v?.event,job,cutoff)||!same(eventPin(v.event),eventPin(pin)))throw Error('The compared forecast edition differs from the original.');
    if(!signal.aborted)setOpened(v.event);
  }
  function select(set,v){set(v);setR(null);setOpened(null);}
  const c=r?.comparison;
  return <section aria-label="Forecast revision comparison"><h6>Forecast revision comparison</h6>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(compare);}}><fieldset disabled={action.locked}><legend>Choose forecast editions</legend>
      <label>Earlier forecast edition<input type="number" required min={1} max={maxRevision-1} value={from} onChange={e=>select(setFrom,e.target.value)}/></label>
      <label>Later forecast edition<input type="number" required min={2} max={maxRevision} value={to} onChange={e=>select(setTo,e.target.value)}/></label></fieldset>
      <button className="text-button" disabled={action.locked}>Compare forecast editions</button></form>
    {action.error&&<p role="alert">{action.error}</p>}{r?.restricted&&<p>Source access is required for every edition in this comparison.</p>}
    {c&&<><p>Forecast editions {c.from.revision} through {c.to.revision} · Cutoff {c.cutoff}</p>
      <dl><dt>Earlier final cost</dt><dd>{signedDollars(c.fromTotals.forecastCents)}</dd><dt>Later final cost</dt><dd>{signedDollars(c.toTotals.forecastCents)}</dd>
        <dt>Final cost change</dt><dd>{signedDollars(c.totals.forecastChangeCents)}</dd><dt>Eligible final cost change</dt><dd>{signedDollars(c.totals.eligibleForecastChangeCents)}</dd></dl>
      <table><caption>Forecast revision effects by category</caption><thead><tr><th>Category</th>{Object.values(forecastEffects).map(l=><th key={l}>{l}</th>)}<th>Final cost change</th><th>Revision evidence</th></tr></thead>
        <tbody>{c.categories.map(row=><tr key={row.category}><th scope="row">{costCategories[row.category]}</th>{Object.keys(forecastEffects).map(k=><td key={k}><Effect row={row} col={k}/></td>)}
          <td>{signedDollars(row.forecastChangeCents)}<div>Eligible {signedDollars(row.eligibleForecastChangeCents)}</div></td><td>{row.changed?<><p>Earlier basis · {row.from.basis}</p><ul>{row.reasons.map(v=><li key={v.revision}>
            Edition {v.revision} · {v.reason} · {v.basis}</li>)}</ul></>:'Unchanged'}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th>{Object.keys(forecastEffects).map(k=><td key={k}><Effect row={c.totals} col={k}/></td>)}<td>{signedDollars(c.totals.forecastChangeCents)}<div>Eligible {signedDollars(c.totals.eligibleForecastChangeCents)}</div></td><td/></tr></tfoot></table>
      <ol aria-label="Compared forecast editions">{c.editions.map(p=><li key={p.id}><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>original(s,p))}>Open compared forecast {p.revision}</button>
        {' · '}{p.actor} · {p.createdAt} {p.reason&&'· '+p.reason}</li>)}</ol><p>Comparison SHA-256 <code>{c.sha256}</code></p>{opened&&<ForecastFacts {...{api,ctx,job,cutoff,onFailure}} event={opened}/>}</>}</section>;
}
