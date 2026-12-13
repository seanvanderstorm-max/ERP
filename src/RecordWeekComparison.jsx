import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import WeeklyObservationList,{duration} from './WeeklyObservationList.jsx';

function WeekVisits({api,onFailure,base,branch,measure,day,minutes,recordId,zone,endpoint,week,period}){
  const [offset,setOffset]=useState(0);
  const query=new URLSearchParams({day,minutes:String(minutes),week,outcome:'all',offset:String(offset)});
  const result=useSingleResult(api,endpoint+'?'+query,r=>{
    if(r.branch!==branch||r.key!==measure.key||r.recordId!==recordId||r.minutes!==minutes||r.day!==day||r.week!==week||r.outcome!=='all'||r.offset!==offset||r.ending!==period.day||r.cutoff!==period.cutoff||r.zone!==zone||r.visits!==period.total)
      throw Error('The observations changed. Reopen the comparison to refresh both weeks.');
    return [r];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button onClick={result.retry}>Retry visits</button></p>:<p role="status">Loading visits…</p>;
  return <>
    <WeeklyObservationList {...{api,onFailure,base,measure,items:data.items,offset,period,zone}}/>
    {offset>0&&<button type="button" onClick={()=>setOffset(offset-50)}>Previous visits</button>}
    {data.next!==null&&<button type="button" onClick={()=>setOffset(data.next)}>Next visits</button>}
  </>;
}

export default function RecordWeekComparison(props){
  const {api,onFailure,base,branch,measure,day,minutes,recordId,zone}=props;
  const [opened,setOpened]=useState(null);
  const endpoint=base+'/'+measure.key+'/time-target/records/'+recordId;
  const result=useSingleResult(api,endpoint+'/weeks?'+new URLSearchParams({day,minutes:String(minutes)}),r=>{
    if(r.branch!==branch||r.key!==measure.key||r.day!==day||r.minutes!==minutes||r.recordId!==recordId||r.zone!==zone||r.selected.day!==day)
      throw Error('The returned weeks do not match this record.');
    return [r];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button onClick={result.retry}>Retry comparison</button></p>:<p role="status">Comparing weeks…</p>;
  const change=data.excessChangeSeconds;
  return <section aria-label="Record week comparison">
    <p>All observations for this record · {minutes.toLocaleString()} min target</p>
    {['previous','selected'].map(week=>{
      const p=data[week],title=week==='previous'?'Previous week':'Selected week';
      return <section key={week} aria-label={title}>
        <h4>{title} ending {p.day}</h4>
        {p.total?<><p>{p.within} within target · {p.above} over target · Total time over target {duration(p.combinedExcessSeconds)}</p>
          <button type="button" aria-expanded={opened===week} onClick={()=>setOpened(opened===week?null:week)}>{opened===week?'Hide visits':'View visits'} ({p.total})</button>
          {opened===week&&<WeekVisits {...props} {...{endpoint,week,period:p}}/>}
        </>:<p>No observations this week.</p>}
      </section>;
    })}
    <p>{change===null?'A change requires observations in both weeks.':change===0?'Total time over target was the same in both weeks.':'Total time over target '+(change>0?'increased':'decreased')+' by '+duration(Math.abs(change))+'.'}</p>
  </section>;
}
