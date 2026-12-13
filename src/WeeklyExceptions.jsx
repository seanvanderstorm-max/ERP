import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
export function PacketItems({items}){
 const [limit,set]=useState(30);return <><ul>{items.slice(0,limit).map(r=><li key={r.area+r.id}><strong>{r.area} · {r.label}</strong> · {r.action} · {r.owner??'Unassigned'} ({r.role}){r.day&&' · '+r.day}<br/>Source {r.id} · Revision {r.revision}</li>)}</ul>{items.length>limit&&<button type="button" onClick={()=>set(n=>n+50)}>Show more exceptions</button>}</>;
}
function Packet({api,branchId,onFailure}){
 const state=useSingleResult(api,'/v1/company-start/'+branchId+'/exceptions',r=>{if(r.branchId!==branchId||!Array.isArray(r.items)||!r.sha256)throw Error('Exception packet could not be verified.');return [r];},onFailure),r=state.items[0];
 if(!r)return <p role="status">{state.error||'Loading exceptions…'} {state.error&&<button type="button" onClick={state.retry}>Retry exceptions</button>}</p>;
 return <><p>Week of {r.week} · Open as of {r.asOf} · {r.zone}{!r.timezoneConfirmed&&' (Texas default)'}</p><p>{r.areas.join(', ')} · {r.items.length} open exceptions</p><PacketItems items={r.items}/>
 <button type="button" onClick={state.retry}>Refresh exceptions</button></>;
}
export default function WeeklyExceptions(props){const [open,set]=useState(false);return <details onToggle={e=>set(e.currentTarget.open)}><summary>Weekly operator exceptions</summary>{open&&<Packet {...props}/>}</details>;}
