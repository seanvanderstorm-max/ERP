import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {marginDates,marginHead,marginPath,marginSelection,verifiedMarginMovement} from './lib/wip-margin-movement.mjs';
import {authenticBridge,bridgePath} from './lib/wip-price-bridge.mjs';
import {validForecast,forecastPath} from './lib/wip-forecast.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {SavedPriceBridge} from './WipApprovedPriceBridge.jsx';
import {ForecastFacts} from './WipWorkpaperForecast.jsx';

const sideLabel={from:'Earlier',to:'Later'};
export default function WipMarginMovement({api,ctx,job,cutoff,onFailure}){
  const path=marginPath(job),action=useAmendmentAction({api,ctx,path,onFailure}),[days,setDays]=useState({from:cutoff,to:cutoff}),[limits,setLimits]=useState(null),[nums,setNums]=useState({}),[r,setR]=useState(null),[proof,setProof]=useState(null);
  function changeDay(side,value){setDays(d=>({...d,[side]:value}));setLimits(null);setR(null);setProof(null);}
  async function available(signal){
    marginDates(days.from,days.to,promiseDay());const map=new Map();
    await Promise.all([...new Set(Object.values(days))].map(async day=>{
      const [price,forecast]=await Promise.all([bridgePath(job,day),forecastPath(job,day)].map(p=>api.request(p,{signal})));
      if(!marginHead(price,job,day)||!marginHead(forecast,job,day))throw Error('The available price and forecast editions could not be verified.');map.set(day,{Price:price.revision,Forecast:forecast.revision});
    }));
    const max={},values={};for(const side of ['from','to'])for(const kind of ['Price','Forecast']){
      const k=side+kind+'Revision';max[k]=map.get(days[side])[kind];values[k]=max[k]?(side==='from'?'1':String(max[k])):'';
    }
    if(!signal.aborted){setLimits(max);setNums(values);setR(null);setProof(null);}
  }
  async function compare(signal){
    const q=marginSelection(days.from,days.to,nums,limits,promiseDay()),v=await api.request(path+'?'+new URLSearchParams(q),{signal});
    if(!await verifiedMarginMovement(v,job,q))throw Error('The two margin bases and their signed price and cost effects could not be verified.');
    if(!signal.aborted){setR(v);setProof(null);}
  }
  async function open(signal,side,kind){
    const edge=r.comparison[side],p=edge[kind],v=await api.request(p.apiPath,{signal}),e=v?.event;
    if(!(kind==='price'?await authenticBridge(e,job,edge.cutoff):await validForecast(e,job,edge.cutoff))||!same(eventPin(e),eventPin(p))||
      (kind==='price'?e.data.closingCents:e.totals.forecastCents)!==edge[kind+'Cents'])throw Error('The selected margin source differs from the retained edition.');
    if(!signal.aborted)setProof({kind,e});
  }
  const c=r?.comparison;
  return <section aria-label="Margin movement"><h5>Margin movement</h5><form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(available);}}><fieldset disabled={action.locked}><legend>Margin comparison cutoffs</legend>
    {Object.entries(sideLabel).map(([side,label])=><label key={side}>{label} margin cutoff<input required type="date" max={promiseDay()} value={days[side]} onChange={e=>changeDay(side,e.target.value)}/></label>)}</fieldset>
    <button className="text-button" disabled={action.locked}>Load margin editions</button></form>
    {action.error&&<p role="alert">{action.error}</p>}{limits&&<form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(compare);}}><fieldset disabled={action.locked}><legend>Compare saved price and cost bases</legend>
      {Object.entries(sideLabel).map(([side,label])=><fieldset key={side}><legend>{label} · {days[side]}</legend>{['Price','Forecast'].map(kind=>{const k=side+kind+'Revision';return limits[k]?
        <label key={k}>{label} {kind.toLowerCase()} edition<input required type="number" min={1} max={limits[k]} value={nums[k]} onChange={e=>{setNums(v=>({...v,[k]:e.target.value}));setR(null);setProof(null);}}/></label>:
        <p key={k}>No saved {kind.toLowerCase()} edition for this cutoff.</p>;})}</fieldset>)}</fieldset>
      <button className="button secondary" disabled={action.locked||Object.values(limits).includes(0)}>Compare margin movement</button></form>}
    {r?.restricted&&<p>Additional source access is required to inspect the selected price and forecast editions.</p>}
    {c&&<><dl><dt>Earlier estimated final margin</dt><dd>{signedDollars(c.from.marginCents)}</dd><dt>Signed price effect</dt><dd>{signedDollars(c.effects.find(v=>v.kind==='signed_price').amountCents)}</dd>
      <dt>Forecast cost effect</dt><dd>{signedDollars(c.effects.find(v=>v.kind==='forecast_cost').amountCents)}</dd><dt>Net margin change</dt><dd>{signedDollars(c.marginChangeCents)}</dd><dt>Later estimated final margin</dt><dd>{signedDollars(c.to.marginCents)}</dd></dl>
      {c.scopeChanged&&<p>The two editions cover different source permissions. Review the source coverage for each cutoff.</p>}
      <table><caption>Sources of estimated final margin</caption><thead><tr><th>Cutoff</th><th>Signed price</th><th>Forecast cost</th><th>Estimated final margin</th><th>Source coverage</th></tr></thead>
        <tbody>{Object.entries(sideLabel).map(([side,l])=>{const e=c[side],word=l.toLowerCase();return <tr key={side}><th scope="row">{l} · {e.cutoff}</th><td>{signedDollars(e.priceCents)}
          <div><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,side,'price'))}>Open {word} margin price</button> · Edition {e.price.revision}</div></td>
          <td>{signedDollars(e.forecastCents)}<div><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,side,'forecast'))}>Open {word} margin forecast</button> · Edition {e.forecast.revision}</div></td>
          <td>{signedDollars(e.marginCents)}</td><td>Job changes {e.scope.job} · Claim changes {e.scope.claim} · Commitments {e.scope.external}</td></tr>;})}</tbody></table>
      <p>Comparison SHA-256 <code>{c.sha256}</code></p>{proof&&(proof.kind==='price'?<SavedPriceBridge {...{api,ctx,job,onFailure}} cutoff={proof.e.cutoff} event={proof.e}/>:<ForecastFacts {...{api,ctx,job,onFailure}} cutoff={proof.e.cutoff} event={proof.e}/>)}</>}</section>;
}
