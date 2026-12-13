import React,{useState} from 'react';
import WeeklyObservationList,{duration} from './WeeklyObservationList.jsx';
import WeeklyRecordSummary from './WeeklyRecordSummary.jsx';
import RecordMovement from './RecordMovement.jsx';
import {useSingleResult} from './useSingleResult.mjs';
import PersonalTimeTarget from './PersonalTimeTarget.jsx';
import OperatingTargetHistory from './OperatingTargetHistory.jsx';

const number=value=>value.toLocaleString(undefined,{maximumFractionDigits:2});
function TargetResults({api,onFailure,base,measure,branch,day,minutes}){
  const [week,setWeek]=useState('selected'),[offset,setOffset]=useState(0);
  const [outcome,setOutcome]=useState('over');
  const [grouped,setGrouped]=useState(false);
  const [movement,setMovement]=useState(false);
  const query=new URLSearchParams({day,minutes:String(minutes),week,offset:String(offset)});
  if(measure.outcomes)query.set('outcome',outcome);
  const result=useSingleResult(api,base+'/'+measure.key+'/time-target?'+query,raw=>{
    if(raw.key!==measure.key||raw.branch!==branch||raw.day!==day||raw.week!==week||raw.minutes!==minutes||raw.offset!==offset||!Array.isArray(raw.items))
      throw Error('The time target results could not be verified.');
    if(measure.outcomes&&(raw.outcome!==outcome||raw.matched!==raw[week]?.[{all:'total',within:'within',over:'above'}[outcome]]))
      throw Error('The observation count could not be verified.');
    return [raw];
  },onFailure);
  const data=result.items[0];
  if(!data)return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry target review</button></p>:<p role="status">Checking elapsed times…</p>;
  const period=data[week],periods=[data.previous,data.selected];
  const matched=data.matched??period.above;
  const metrics=[
    ['Within target','within',number],['Over target','above',number],['Total measured','total',number],
    ['Share over target','percent',value=>number(value)+'%'],['Distinct records over target','overRecords',number],
    ['Combined time above target','combinedExcessSeconds',duration],['Largest individual overrun','longestExcessSeconds',duration]
  ];
  const change=periods.every(p=>p.total>0)?data.selected.percent-data.previous.percent:null;
  function choose(value){setWeek(value);setOffset(0);}
  return <section aria-label="Time target results">
    <table><caption>Target of {number(minutes)} minutes · weeks ending</caption>
      <thead><tr><th scope="col">Result</th>{periods.map(p=><th key={p.day} scope="col">{p.day}</th>)}</tr></thead>
      <tbody>{metrics.map(([label,key,format])=>
        <tr key={key}><th scope="row">{label}</th>{periods.map(p=><td key={p.day}>{p[key]===null?'—':format(p[key])}</td>)}</tr>)}</tbody>
    </table>
    {change!==null&&<p>Share over target changed by {change>0?'+':''}{number(change)} percentage points.</p>}
    <p>Combined time adds the excess duration of each stay, including stays that overlap.</p>
    {measure.recordMovement&&<button type="button" aria-expanded={movement} onClick={()=>setMovement(!movement)}>{movement?'Return to weekly observations':'Review changes across records'}</button>}
    {movement?<RecordMovement {...{api,onFailure,base,measure,branch,day,minutes,zone:data.zone,previous:data.previous,selected:data.selected}}/>:<>
    <label>Week to inspect<select aria-label="Week to inspect" value={week} onChange={e=>choose(e.target.value)}>
      <option value="selected">Selected week · {data.selected.day}</option><option value="previous">Previous week · {data.previous.day}</option>
    </select></label>
    {measure.outcomes&&<label>Observation outcome<select value={outcome} onChange={e=>{setOutcome(e.target.value);setOffset(0);}}>
      <option value="over">Over target</option><option value="within">Within target</option><option value="all">All observations</option>
    </select></label>}
    {measure.recordSummary&&<button type="button" aria-pressed={grouped} onClick={()=>{setGrouped(!grouped);setOffset(0);}}>Group by record</button>}
    {grouped&&measure.recordSummary?<WeeklyRecordSummary key={[branch,measure.key,day,week,outcome,minutes].join('/')} {...{api,onFailure,base,branch,measure,day,minutes,week,outcome,period,zone:data.zone,matched}}/>:!period.total?<p>No observations for this week.</p>:!matched?<p>{outcome==='within'?'No observations were within the target.':'All measured stays were within the target.'}</p>:!data.items.length?<p>This page is empty. <button type="button" onClick={()=>setOffset(0)}>Return to first page</button></p>:<>
      <p>Showing {offset+1}–{offset+data.items.length} of {matched} {{all:'observations',over:'over target',within:'within target'}[outcome]}, longest first.</p>
      <WeeklyObservationList {...{api,onFailure,base,measure,offset,period,items:data.items,zone:data.zone}}/>
      {offset>0&&<button type="button" onClick={()=>setOffset(offset-50)}>{outcome==='over'?'Previous exceptions':'Previous results'}</button>}
      {data.next!==null&&<button type="button" onClick={()=>setOffset(data.next)}>{outcome==='over'?'Next exceptions':'Next results'}</button>}
    </>}
    </>}
  </section>;
}
function ReviewedTarget(props){
  const [detailDay,setDetailDay]=useState(props.day);
  return <>
    {props.measure.targetHistory&&<OperatingTargetHistory {...props} onSelect={setDetailDay}/>}
    {detailDay!==props.day&&<p>Reviewing week ending {detailDay}. <button type="button" onClick={()=>setDetailDay(props.day)}>Return to reporting week</button></p>}
    <TargetResults key={detailDay} {...props} day={detailDay}/>
  </>;
}
export default function OperatingTimeTarget(props){
  const initial=props.initialMinutes??null;
  const [open,setOpen]=useState(initial!==null);
  const [amount,setAmount]=useState(initial===null?'':String(initial)),[unit,setUnit]=useState(initial===null?'60':'1'),[applied,setApplied]=useState(initial),[error,setError]=useState('');
  function apply(e){
    e.preventDefault();
    const raw=Number(amount)*Number(unit),minutes=Math.round(raw);
    if(amount.trim()===''||!Number.isFinite(raw)||raw<0||raw>52560000||Math.abs(raw-minutes)>0.0000001){
      setError('Choose a duration in whole minutes, up to 52,560,000 minutes.');return;
    }
    setError('');setApplied(minutes);
  }
  function restore(minutes){
    const hours=minutes>0&&minutes%60===0;
    setUnit(hours?'60':'1');setAmount(String(hours?minutes/60:minutes));setError('');setApplied(minutes);
  }
  return <details open={open} onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}><summary>Review against a time target</summary>
    <p>Enter an elapsed-time target for both weeks. A stay exactly at the target counts as within it.</p>
    <form onSubmit={apply}>
      <label>Target duration<input type="number" required min="0" step="any" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      <label>Target unit<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="1">Minutes</option><option value="60">Hours</option><option value="1440">Days of 24 hours</option></select></label>
      <button type="submit">Review time target</button>{error&&<p role="alert">{error}</p>}
    </form>
    {open&&<PersonalTimeTarget {...props} applied={applied} onUse={restore}/>}
    {applied!==null&&<ReviewedTarget key={[props.branch,props.measure.key,props.day,applied].join('/')} {...props} minutes={applied}/>}
  </details>;
}
