import React,{useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {words} from './CashForecastFields.jsx';

export default function CashOutlayBreakdown({plan}){
  const [picked,setPicked]=useState('');
  const selected=plan.weeks.find(w=>w.startOn===picked)??null;
  const byType=new Map();
  const first=selected?.startOn??plan.startOn;
  const last=selected?.endOn??plan.weeks.at(-1)?.endOn;
  for(const row of plan.lines??[]){
    if(row.direction!=='outflow'||row.confidence==='scenario'||row.date>last||row.date<first&&first!==plan.startOn)continue;
    const bucket=row.category||row.sourceKind;
    byType.set(bucket,(byType.get(bucket)??0n)+BigInt(row.amountCents));
  }
  if(!plan.lines?.some(row=>row.direction==='outflow'))return null;
  return <details><summary>Expected outlays by category</summary><label>Outlay period<select value={picked} onChange={e=>setPicked(e.target.value)}>
    <option value="">All 13 weeks</option>{plan.weeks.map(w=><option key={w.startOn} value={w.startOn}>Week of {w.startOn}</option>)}</select></label>
    {byType.size===0?<p>No expected outlays in this period.</p>:<dl className="cash-values">{[...byType].sort(([a],[b])=>a.localeCompare(b)).map(([k,n])=>
      <React.Fragment key={k}><dt>{words(k)}</dt><dd>{showCents(n)}</dd></React.Fragment>)}
      <dt>Total expected outlays</dt><dd>{showCents([...byType.values()].reduce((a,b)=>a+b,0n))}</dd></dl>}</details>;
}
