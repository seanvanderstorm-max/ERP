import React,{useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function CashVarianceReport({history}){
  const records=history.filter(e=>e.action==='backtest_forecast_week').slice().reverse();
  const [selected,select]=useState('');
  if(!records.length)return null;
  const record=records.find(e=>e.sha256===selected)??records[0];
  const result=record.result;
  return <section><h3>Forecast versus actual</h3><label>Saved comparison<select value={record.sha256} onChange={e=>select(e.target.value)}>
    {records.map(e=><option key={e.sha256} value={e.sha256}>Week of {e.result.weekStart} · Edition {e.revision}</option>)}</select></label>
    <div className="cash-week-scroll"><table aria-label="Weekly forecast variance"><thead><tr>
      <th scope="col">Cash measure</th><th scope="col">Approved forecast</th><th scope="col">Observed actual</th><th scope="col">Actual less forecast</th>
    </tr></thead><tbody>{[['Opening','openingCents'],['Receipts','inflowCents'],['Outlays','outflowCents'],['Closing','endingCents']].map(([label,key])=>
      <tr key={key}><th scope="row">{label}</th><td>{showCents(result.forecast[key])}</td><td>{showCents(result.actual[key])}</td><td>{showCents(result.variance[key])}</td></tr>)}</tbody></table></div>
    <p>{result.explanation}</p>
    {result.baselineTiming==='before_week'&&<p>Forecast approved before the week began.</p>}
    {result.baselineTiming==='retrospective'&&<p>Retrospective comparison. The forecast was approved after this week began.</p>}</section>;
}
