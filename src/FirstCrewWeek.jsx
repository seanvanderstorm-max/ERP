import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {PageControls} from './InventoryChoices.jsx';
function Week({api,onFailure,path}){
 const r=useSingleResult(api,path,v=>[v],onFailure),result=r.items[0];
 return <><PageControls page={r} label="More crew availability"/>{result&&<><p>{result.zone} · {result.confirmed?'Confirmed branch timezone':'Provisional timezone'}</p><ul>{result.days.map(d=><li key={d.day}>{d.day} · {d.freeMinutes?d.freeMinutes+' available capacity-minutes':'No available crew capacity'}{d.coverage.map(c=><small key={c.id}>{c.name} · {c.availableCapacityMinutes} free · {c.overbookedCapacityMinutes} overbooked</small>)}</li>)}</ul></>}</>;
}
export default function FirstCrewWeek({api,onFailure,branchId}){
 const [date,set]=useState(''),[week,show]=useState('');
 return <details><summary>First-week crew availability</summary><label>First operating Monday<input type="date" value={date} onChange={e=>set(e.target.value)}/></label><button type="button" disabled={!date} onClick={()=>show(date)}>Check crew coverage</button>{week&&<Week {...{api,onFailure}} path={'/v1/company-start/'+branchId+'/crew-week?week='+week}/>}</details>;
}