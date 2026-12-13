import React,{useState} from 'react';
import RevisionTrace from './BaselineRevisionTrace.jsx';
import {useSingleResult} from './useSingleResult.mjs';

function Records({api,onFailure,branch,base,measure,day,minutes,weeks,onSelect}){
  const [offset,setOffset]=useState(0);
  const query=new URLSearchParams({day,minutes:String(minutes),weeks:String(weeks),offset:String(offset)});
  const result=useSingleResult(api,base+'/'+measure.key+'/target-history/recurring?'+query,raw=>{
    if(raw.branch!==branch||raw.key!==measure.key||raw.day!==day||raw.weeks!==weeks||raw.minutes!==minutes||raw.offset!==offset||!Array.isArray(raw.items))
      throw Error('The recurring records could not be verified.');
    return [raw];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry recurring records</button></p>:<p role="status">Loading recurring records…</p>;
  if(!data.total)return <p>No records exceeded the target in two or more weeks.</p>;
  return <section aria-label="Recurring records">
    <p>{data.total.toLocaleString()} {data.total===1?'record exceeded':'records exceeded'} the target in at least two weeks.</p>
    <ol start={offset+1}>{data.items.map(row=><li key={row.recordId}>
      <strong>{row.purchaseOrderNumber&&row.purchaseOrderNumber+' · '}{row.label}</strong>
      <p>{row.weeksOver} weeks over target · {row.observationsOver} late observations · {row.firstWeek} to {row.lastWeek}</p>
      <button type="button" onClick={()=>onSelect(row.lastWeek)}>Review week ending {row.lastWeek}</button>
      <RevisionTrace {...{api,onFailure,base,measure,row}} report={{day:row.lastWeek,zone:data.zone,observed:row.observed}}/>
    </li>)}</ol>
    {offset>0&&<button type="button" onClick={()=>setOffset(Math.max(0,offset-25))}>Previous recurring records</button>}
    {data.next!==null&&<button type="button" onClick={()=>setOffset(data.next)}>Next recurring records</button>}
  </section>;
}
export default function RecurringTargetRecords(props){
  const [open,setOpen]=useState(false);
  return <details open={open} onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}>
    <summary>Records over target in multiple weeks</summary>
    {open&&<Records {...props}/>}
  </details>;
}
