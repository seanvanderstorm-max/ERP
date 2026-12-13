import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import PeriodRecordReview from './PeriodRecordReview.jsx';

const format=n=>n.toLocaleString(undefined,{maximumFractionDigits:1});
function Comparison({api,onFailure,branch,base,measure,day,minutes,weeks,onEarlier}){
  const [group,selectGroup]=useState(null);
  const query=new URLSearchParams({day,minutes:String(minutes),weeks:String(weeks)});
  const result=useSingleResult(api,base+'/'+measure.key+'/target-history/periods?'+query,raw=>{
    if(raw.branch!==branch||raw.key!==measure.key||raw.day!==day||raw.minutes!==minutes||raw.weeks!==weeks||raw.recent?.lastDay!==day||!raw.previous?.lastDay)
      throw Error('The period comparison could not be verified.');
    return [raw];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry period comparison</button></p>:<p role="status">Comparing periods…</p>;
  return <section aria-label="Target period comparison">
    <table><caption>Consecutive {weeks}-week periods</caption>
      <thead><tr><th scope="col">Period</th><th scope="col">Measured</th><th scope="col">Over target</th><th scope="col">Share over</th></tr></thead>
      <tbody>{[data.previous,data.recent].map(p=><tr key={p.lastDay}><th scope="row">{p.firstDay} to {p.lastDay}</th>
        <td>{format(p.total)}</td><td>{format(p.above)}</td><td>{p.percent===null?'—':format(p.percent)+'%'}</td></tr>)}</tbody>
    </table>
    {data.changePoints!==null?<p>Share over target changed by {data.changePoints>0?'+':''}{format(data.changePoints)} percentage points.</p>:<p>Both periods need observations to calculate a change in share.</p>}
    <dl>{[['both','Records over target in both periods',data.both],['earlier','Over only in the earlier period',data.earlierOnly],['recent','Over only in the recent period',data.recentOnly]].map(([value,label,count])=>
      <React.Fragment key={value}><dt>{label}</dt><dd>{measure.periodRecords
        ?<button type="button" aria-label={'Review '+label.toLowerCase()} aria-pressed={group===value} onClick={()=>selectGroup(value)}>{format(count)} {count===1?'record':'records'}</button>
        :format(count)}</dd></React.Fragment>)}</dl>
    {group&&measure.periodRecords&&<PeriodRecordReview key={[branch,measure.key,day,minutes,weeks,group].join('/')} {...{api,onFailure,branch,base,measure,day,minutes,weeks,group}}/>}
    <button type="button" onClick={()=>onEarlier(data.previous.lastDay)}>Review earlier weeks</button>
  </section>;
}

export default function TargetPeriodComparison(props){
  const [open,setOpen]=useState(false);
  return <details open={open} onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}>
    <summary>Compare with the preceding period</summary>
    {open&&<Comparison {...props}/>}
  </details>;
}
