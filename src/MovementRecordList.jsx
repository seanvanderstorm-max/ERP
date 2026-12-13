import React from 'react';
import {duration} from './WeeklyObservationList.jsx';

function weekValue(excess,visits){
  return visits===null?'No observations':visits+' '+(visits===1?'visit':'visits')+' · '+duration(excess)+' over target';
}

export default function MovementRecordList({data,offset,setOffset,setFocus}){
  return <>
    {!!data.items.length&&<ol aria-label="Records by weekly change" start={offset+1}>{data.items.map(r=><li key={r.recordId}>
      <button type="button" onClick={()=>setFocus(r)}>{r.purchaseOrderNumber&&r.purchaseOrderNumber+' · '}{r.label||r.recordId}</button>
      <div>Previous · {weekValue(r.previousExcess,r.previousVisits)}</div><div>Selected · {weekValue(r.selectedExcess,r.selectedVisits)}</div>
      {r.change!==null&&<div>{r.change===0?'No change':duration(Math.abs(r.change))+(r.change>0?' more over target':' less over target')}</div>}
    </li>)}</ol>}
    {offset>0&&<button type="button" onClick={()=>setOffset(offset-50)}>Previous records</button>}
    {data.next!==null&&<button type="button" onClick={()=>setOffset(data.next)}>Next records</button>}
  </>;
}
