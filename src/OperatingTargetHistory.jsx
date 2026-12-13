import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import RecurringTargetRecords from './RecurringTargetRecords.jsx';
import TargetPeriodComparison from './TargetPeriodComparison.jsx';

const percent=value=>value.toLocaleString(undefined,{maximumFractionDigits:1})+'%';

function HistoryTable({api,onFailure,branch,base,measure,day,minutes,weeks,onSelect,onEarlier}){
  const query=new URLSearchParams({day,minutes:String(minutes),weeks:String(weeks)});
  const result=useSingleResult(api,base+'/'+measure.key+'/target-history?'+query,raw=>{
    if(raw.branch!==branch||raw.key!==measure.key||raw.day!==day||raw.minutes!==minutes||raw.weeks!==weeks||
      !Array.isArray(raw.items)||raw.items.length!==weeks||raw.items.at(-1)?.day!==day)throw Error('The target history could not be verified.');
    return [raw];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry history</button></p>:<p role="status">Loading target history…</p>;
  return <section aria-label="Operating target history">
    <p>{data.total?data.above.toLocaleString()+' of '+data.total.toLocaleString()+' weekly observations over target ('+percent(data.percent)+'). Distinct records over target: '+data.distinctRecordsOver.toLocaleString()+'.':'No observations in this period.'}</p>
    {data.kind==='open'&&<p>An open record can appear at more than one weekly cutoff. Each distinct record is counted once across the period.</p>}
    <table><caption>Weeks ending · {data.zone}</caption>
      <thead><tr><th scope="col">Week ending</th><th scope="col">Measured</th><th scope="col">Over target</th><th scope="col">Share over</th></tr></thead>
      <tbody>{data.items.slice().reverse().map(w=><tr key={w.day}><th scope="row"><button type="button" aria-label={'Review week ending '+w.day} onClick={()=>onSelect(w.day)}>{w.day}</button></th>
        <td>{w.total.toLocaleString()}</td><td>{w.above.toLocaleString()}</td><td>{w.total?percent(100*w.above/w.total):'—'}</td></tr>)}</tbody>
    </table>
    <TargetPeriodComparison key={'periods-'+day+'-'+weeks} {...{api,onFailure,branch,base,measure,day,minutes,weeks,onEarlier}}/>
    <RecurringTargetRecords key={[branch,measure.key,day,minutes,weeks].join('/')} {...{api,onFailure,branch,base,measure,day,minutes,weeks,onSelect}}/>
  </section>;
}

export default function OperatingTargetHistory({onSelect,...props}){
  const [open,setOpen]=useState(props.initialWeeks!=null),[weeks,setWeeks]=useState(props.initialWeeks??4);
  const [historyDay,setHistoryDay]=useState(props.day);
  return <details open={open} onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}>
    <summary>View target history</summary>
    {open&&<><label>History length<select value={weeks} onChange={e=>setWeeks(Number(e.target.value))}>
      {[4,8,13].map(n=><option key={n} value={n}>{n} completed weeks</option>)}</select></label>
      {historyDay!==props.day&&<p>History through {historyDay}. <button type="button" onClick={()=>setHistoryDay(props.day)}>Return to selected history</button></p>}
      <HistoryTable {...props} day={historyDay} weeks={weeks} onEarlier={setHistoryDay} onSelect={day=>{setOpen(false);onSelect(day);}}/></>}
  </details>;
}
