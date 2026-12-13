import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import RevisionTrace from './BaselineRevisionTrace.jsx';

function duration(seconds){
  const whole=Math.floor(seconds);
  const hours=Math.floor(whole/3600),minutes=Math.floor(whole%3600/60);
  const remainder=Number((seconds-hours*3600-minutes*60).toFixed(6));
  return [hours&&hours+' h',minutes&&minutes+' min',(remainder||(!hours&&!minutes))?remainder+' s':''].filter(Boolean).join(' ');
}
function Observations(props){
  const {api,onFailure,base,branch,measure,recordId,week,day,minutes,weeks,group,zone}=props;
  const [pages,turn]=useState([0]);
  const query=new URLSearchParams({day,minutes:String(minutes),weeks:String(weeks),group});
  if(pages.at(-1))query.set('afterRevision',String(pages.at(-1)));
  const path=base+'/'+measure.key+'/target-history/periods/records/'+recordId+'/weeks/'+week.day+'?'+query;
  const result=useSingleResult(api,path,r=>{
    if(r.branch!==branch||r.key!==measure.key||r.recordId!==recordId||r.week!==week.day||r.day!==day||r.group!==group||r.minutes!==minutes||r.weeks!==weeks||r.zone!==zone||r.total!==week.total||r.above!==week.above||!Array.isArray(r.items))
      throw Error('Weekly evidence has changed. Reopen the period record to refresh it.');
    return [r];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry observations</button></p>:<p role="status">Loading observations…</p>;
  const stamp=value=>new Date(value).toLocaleString(undefined,{timeZone:zone,timeZoneName:'short'});
  return <section aria-label={'Observations for '+week.day}>
    <ol aria-label="Individual observations" start={(pages.length-1)*25+1}>{data.items.map(item=><li key={item.revision}>
      <strong>{item.above?duration(item.excessSeconds)+' over target':'Within target'}</strong> · {duration(item.elapsedSeconds)} elapsed
      <div>Entered {stamp(item.entered)}</div>
      <div>{data.kind==='open'?'Open at cutoff':'Completed'} {stamp(item.measuredUntil)}</div>
      <RevisionTrace {...props} row={{recordId,revision:item.revision}} report={{day:week.day,observed:data.observed,zone}}/>
    </li>)}</ol>
    {pages.length>1&&<button type="button" onClick={()=>turn(pages.slice(0,-1))}>Previous observations</button>}
    {data.next!==null&&<button type="button" onClick={()=>turn([...pages,data.next])}>Next observations</button>}
  </section>;
}
export default function RecordWeekObservations(props){
  const [open,setOpen]=useState(false);
  const {week,zone,recordId}=props;
  return <>
    <button type="button" aria-expanded={open} aria-label={'Review observations for '+week.day} onClick={()=>setOpen(!open)}>{open?'Hide observations':week.total===1?'Review observation':'Review '+week.total+' observations'}</button>
    {open?<Observations {...props}/>:week.total===1&&<RevisionTrace {...props} row={{recordId,revision:week.revision}} report={{day:week.day,observed:week.observed,zone}}/>}
  </>;
}
