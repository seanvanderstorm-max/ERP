import React,{useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {eventLabel} from './CashEventChoice.jsx';

export default function CashSnapshotReview({history}){
  const snapshots=history.filter(e=>e.action==='prepare_forecast_snapshot').slice().reverse();
  const [selected,select]=useState('');
  if(!snapshots.length)return null;
  const chosen=snapshots.find(e=>e.sha256===selected)??snapshots[0];
  const approved=history.find(e=>e.action==='approve_forecast_snapshot'&&e.data.snapshot.sha256===chosen.sha256);
  const weeks=chosen.result.facts?.weeks??[];
  return <details><summary>Dated forecast versions</summary>
    <label>View forecast version<select value={chosen.sha256} onChange={e=>select(e.target.value)}>
      {snapshots.map(e=><option key={e.sha256} value={e.sha256}>{eventLabel(e)}</option>)}</select></label>
    <p>{approved?'Independently approved · Edition '+approved.revision:'Awaiting independent approval'} · Prepared {chosen.result.preparedOn}</p>
    <p>{chosen.data.reason}</p>
    <div className="cash-week-scroll"><table aria-label="Saved forecast balances"><thead><tr><th scope="col">Week starting</th><th scope="col">Saved opening</th><th scope="col">Saved receipts</th><th scope="col">Saved outlays</th><th scope="col">Saved closing</th></tr></thead>
      <tbody>{weeks.map(w=><tr key={w.startOn}><th scope="row">{w.startOn}</th>{[w.openingCents,w.inflowCents,w.outflowCents,w.endingCents].map((v,i)=><td key={i}>{showCents(v)}</td>)}</tr>)}</tbody></table></div>
  </details>;
}
