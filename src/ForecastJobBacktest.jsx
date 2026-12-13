import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {PageControls} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';
function Results({api,onFailure,path}){
 const r=useSingleResult(api,path,v=>{if(v.financialEffect!=='none'||v.weeks?.length!==13)throw Error('The frozen weeks could not be verified.');return [v];},onFailure);
 const result=r.items[0];return <><PageControls page={r} label="More backtest records"/>{result&&<><p>Baseline approved {result.approvedOn} · Edition {result.approved.revision}</p>
 <table aria-label="Job forecast and actual receipt weeks"><thead><tr>{['Week starting','Original forecast','Applied receipts','Difference','Timing difference','Unmatched amount','Baseline timing'].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{result.weeks.map(w=><tr key={w.start}><th>{w.start}</th><td>{showCents(w.forecastCents)}</td><td>{showCents(w.receiptCents)}</td><td>{showCents(w.differenceCents)}</td><td>{showCents(w.effects.timingCents)}</td><td>{showCents(w.effects.amountCents)}{w.effects.reasons.length>0&&<details><summary>Explain receipt difference</summary><ul>{w.effects.reasons.map((v,i)=><li key={i}>{v.kind.replaceAll('_',' ')} · {v.forecastDate??'—'} → {v.actualDate??'—'} · {showCents(v.amountCents)}</li>)}</ul></details>}</td><td>{w.timing}</td></tr>)}</tbody></table></>}</>;
}
export default function ForecastJobBacktest({api,onFailure,planId,jobId,history}){
 const approvals=history.filter(e=>e.action==='approve_forecast_snapshot'),[selected,set]=useState(null);
 return <section aria-label="Frozen job receipt backtest"><h5>Frozen job receipt backtest</h5><label>Approved forecast for this job<select value={selected??''} onChange={e=>set(e.target.value)}><option value="">Choose an edition</option>{approvals.map(e=><option key={e.id} value={e.sha256}>{e.result.label} · Edition {e.revision}</option>)}</select></label>
 {approvals.filter(e=>e.sha256===selected).map(e=><Results key={e.sha256} {...{api,onFailure}} path={'/v1/cash-forecasts/'+planId+'/job-backtests/'+jobId+'?'+new URLSearchParams({revision:e.revision,sha256:e.sha256})}/>)}</section>;
}