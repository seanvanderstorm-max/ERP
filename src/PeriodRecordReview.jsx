import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import RevisionTrace from './BaselineRevisionTrace.jsx';
import RecordWeekObservations from './RecordWeekObservations.jsx';

function useRecords(props,recordId,after){
  const {api,onFailure,base,measure,branch,day,minutes,weeks,group}=props;
  const query=new URLSearchParams({day,minutes:String(minutes),weeks:String(weeks),group});
  if(after)query.set('after',after);
  const path=base+'/'+measure.key+'/target-history/periods/records'+(recordId?'/'+recordId:'')+'?'+query;
  return useSingleResult(api,path,raw=>{
    if(raw.branch!==branch||raw.key!==measure.key||raw.day!==day||raw.minutes!==minutes||raw.weeks!==weeks||raw.group!==group||raw.recordId!==recordId||!Array.isArray(raw.items))
      throw Error('The period records could not be verified.');
    return [raw];
  },onFailure);
}

function Loading({result}){
  return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry period records</button></p>:<p role="status">Loading period records…</p>;
}
function WeeklyEvidence({recordId,...props}){
  const result=useRecords(props,recordId),data=result.items[0];
  if(!data)return <Loading result={result}/>;
  return <ol aria-label="Weekly evidence">{data.items.map(w=><li key={w.day}>
    <strong>{w.day}</strong> · {w.earlier?'Earlier':'Recent'} period · {w.total?w.above+' of '+w.total+' over target':'No observations'}
    {w.total>0&&props.measure.weekStays
      ?<RecordWeekObservations {...props} recordId={recordId} week={w} zone={data.zone}/>
      :w.revision!=null&&<RevisionTrace {...props} row={{recordId,revision:w.revision}} report={{day:w.day,observed:w.observed,zone:data.zone}}/>}
  </li>)}</ol>;
}
export default function PeriodRecordReview(props){
  const [pages,setPages]=useState([null]),[selected,select]=useState(null);
  const result=useRecords(props,undefined,pages.at(-1)),data=result.items[0];
  if(!data)return <Loading result={result}/>;
  function turn(next){select(null);setPages(next);}
  return <section aria-label="Period record review">
    <p>{data.total.toLocaleString()} {data.total===1?'record':'records'} in this group.</p>
    <ul style={{overflowWrap:'anywhere'}}>{data.items.map(r=><li key={r.recordId}>
      <button type="button" aria-expanded={selected===r.recordId} onClick={()=>select(selected===r.recordId?null:r.recordId)}>{r.purchaseOrderNumber?r.purchaseOrderNumber+' · ':''}{r.label||r.recordId}</button>
      <p>{r.earlierWeeks} earlier weeks and {r.recentWeeks} recent weeks over target · {r.lateObservations} over-target observations · {r.firstWeek} to {r.lastWeek}</p>
      {selected===r.recordId&&<WeeklyEvidence {...props} recordId={r.recordId}/>}
    </li>)}</ul>
    {pages.length>1&&<button type="button" onClick={()=>turn(pages.slice(0,-1))}>Previous records</button>}
    {data.next&&<button type="button" onClick={()=>turn([...pages,data.next])}>Next records</button>}
  </section>;
}
