import React from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function CashConfidenceTable({plan}){
  const rows=plan.confidenceBridge?.weeks;
  if(!rows)return null;
  if(rows.length!==13||rows.some((r,i)=>r.startOn!==plan.weeks[i].startOn))return <p role="alert">The cash confidence categories could not be verified.</p>;
  return <details><summary>Weekly cash by confidence</summary><div className="cash-week-scroll"><table aria-label="Weekly confidence bridge">
    <thead><tr><th scope="col">Week starting</th><th scope="col">Committed closing</th><th scope="col">With expected cash</th><th scope="col">With scenario cash</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.startOn}><th scope="row">{r.startOn}</th><td>{showCents(r.committedEndingCents)}</td><td>{showCents(r.expectedEndingCents)}</td><td>{showCents(r.scenarioEndingCents)}</td></tr>)}</tbody></table></div></details>;
}
