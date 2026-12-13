import React,{useState} from 'react';
import './operating-week-comparison.css';
import {useSingleResult} from './useSingleResult.mjs';
import OperatingTimeTarget from './OperatingTimeTarget.jsx';
import {operatingWeekEnd} from './operatingWeekEnd.mjs';

const amount = n=>n.toLocaleString(undefined,{maximumFractionDigits:2});
const signed = n=>(n>0?'+':'')+amount(n);

function Comparison({api,onFailure,base,measure,day,branch,renderRecords,initialMinutes,initialWeeks}){
  const [detail,setDetail]=useState('');
  const result=useSingleResult(api,base+'/'+measure.key+'/weeks?day='+encodeURIComponent(day),raw=>{
    if(raw.branch!==branch||raw.key!==measure.key||raw.selected?.day!==day||!raw.previous?.day||!raw.change)
      throw Error('The weekly comparison could not be verified.');
    return [raw];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry comparison</button></p>:<p role="status">Loading weekly comparison…</p>;
  const {selected,previous,change}=data;
  const rows=[
    [data.to?'Completed stays':'Open records at cutoff','count'],
    ...(data.to?[['Distinct records','records'],['Repeat completions','repeatStays']]:[]),
    [data.to?'Median duration (hours)':'Median age (hours)','medianHours'],
    [data.to?'Longest duration (hours)':'Oldest age (hours)','longestHours']
  ];
  return <section aria-label="Weekly comparison" className="operating-week-comparison">
    <p>{data.to?'Completed stays during each seven-day period':'Open records at the close of each period'}. Dates use {data.zone}.</p>
    <table><caption>{measure.title} · weeks ending</caption><thead><tr><th scope="col">Measure</th><th scope="col">{previous.day}</th><th scope="col">{selected.day}</th><th scope="col">Change</th></tr></thead>
      <tbody>{rows.map(([label,key])=><tr key={key}><th scope="row">{label}</th>{[previous,selected].map(week=><td key={week.day}>{week[key]===null?'—':amount(week[key])}</td>)}
        <td>{change[key]===null?'—':signed(change[key]??(selected[key]-previous[key]))}</td></tr>)}</tbody></table>
    {data.to&&<p>Repeat completions count additional stays completed by the same record within that week.</p>}
    {data.movement&&<section aria-label="Queue movement"><h4>Queue movement</h4>
      <dl><dt>Still in the same stay</dt><dd>{amount(data.movement.carried)}</dd>
        <dt>New or reopened stays at the selected cutoff</dt><dd>{amount(data.movement.entered)}</dd>
        <dt>Prior stays that ended</dt><dd>{amount(data.movement.ended)}</dd></dl>
      <p>A record that left the queue and returned counts as one ended stay and one new stay.</p>
    </section>}
    <p>{change.percent===null?'No prior volume for a percentage comparison.':'Volume change '+signed(change.percent)+'%'}</p>
    {(!previous.count||!selected.count)&&<p>Hours require at least one matching record in each week being compared.</p>}
    {[previous,selected].map((week,i)=><button key={week.day} type="button" aria-expanded={detail===week.day} onClick={()=>setDetail(detail===week.day?'':week.day)}>
      {i?'Selected':'Previous'} week records</button>)}
    {detail&&<div key={detail}><h4>Records for week ending {detail}</h4>{renderRecords(detail)}</div>}
    {measure.timeTarget&&<OperatingTimeTarget {...{api,onFailure,base,branch,measure,day,initialMinutes,initialWeeks}}/>}
  </section>;
}

export default function OperatingWeekComparison({day,today,...rest}){
  const [open,setOpen]=useState(rest.initialMinutes!=null);
  const end=operatingWeekEnd(day,today);
  return <details open={open} onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}><summary>Compare operating weeks</summary>
    {open&&<>{day===today&&<p>Today is still in progress. This comparison runs through {end}.</p>}
      <Comparison {...rest} day={end}/></>}
  </details>;
}
