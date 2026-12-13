import React from 'react';
import {reviewPriorities} from './reviewPriority.mjs';
import {reviewPriorityKeys} from './reviewPriorityKeys.mjs';
import {reviewPriorityDetailKeys} from './reviewPriorityDetailKeys.mjs';
import {duration} from './WeeklyObservationList.jsx';

export function measured(seconds,visits){
  return visits===null?'No observations':duration(seconds)+' over target · '+visits.toLocaleString()+' '+(visits===1?'visit':'visits');
}
export function effect(seconds){
  if(seconds===0)return 'No net change';
  return duration(Math.abs(seconds))+(seconds>0?' added':' removed');
}
export default function MovementTotals({values,groups,previousDay,day,onChoose,measureKey}){
  const total=values.all;
  const priorities=reviewPriorityKeys.has(measureKey) ? reviewPriorities(groups,values) : [];
  return <section aria-label="Weekly total reconciliation" style={{overflowWrap:'anywhere'}}>
    <h4>Time over target across all records</h4>
    <p>Week ending {previousDay} · {measured(total.previousExcess,total.previousVisits)}</p>
    <p>Week ending {day} · {measured(total.selectedExcess,total.selectedVisits)}</p>
    {total.n?<p><strong>{effect(total.contribution)}</strong> across {total.n.toLocaleString()} {total.n===1?'record':'records'}</p>:<p>No records observed in either week.</p>}
    {total.n>0&&<>
      <p>Each record contributes once. Records observed in only one week contribute that week’s measured time to the difference.</p>
      {reviewPriorityKeys.has(measureKey) && <section aria-label="Suggested review">
        <h4>Suggested review</h4>
        {priorities.length ? <>
          <p>Largest increase in time over target across a record group{priorities.length>1?' (tie)':''}.</p>
          {priorities.map(([id,title])=><button type="button" key={id} onClick={()=>onChoose(id)}>
            Review {title} · {effect(values[id].contribution)}
          </button>)}
        </> : <p>No group added time over target.</p>}
      </section>}
      {reviewPriorityDetailKeys.has(measureKey) && priorities.length>0 && <details aria-label="Suggested review inputs">
        <summary>Why this group is suggested</summary>
        {priorities.map(([id,title])=><div key={id}>
          <h5>{title}</h5>
          <p>Previous week group total · {measured(values[id].previousExcess,values[id].previousVisits)}</p>
          <p>Selected week group total · {measured(values[id].selectedExcess,values[id].selectedVisits)}</p>
          <p>{effect(values[id].contribution)} across {values[id].n.toLocaleString()} {values[id].n===1?'record':'records'}</p>
        </div>)}
      </details>}
      <ul aria-label="Contributions by record group">{groups.map(([id,title])=>{
        const row=values[id];
        if(!row)return null;
        return <li key={id}><button type="button" onClick={()=>onChoose(id)}>{title} ({row.n.toLocaleString()})</button>
          <div>Previous · {measured(row.previousExcess,row.previousVisits)}</div>
          <div>Selected · {measured(row.selectedExcess,row.selectedVisits)}</div>
          <div>{effect(row.contribution)}</div></li>;
      })}</ul>
    </>}
  </section>;
}
