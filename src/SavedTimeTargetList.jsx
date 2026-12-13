import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {operatingWeekEnd} from './operatingWeekEnd.mjs';

function List({api,onFailure,branch,base,onChoose,day,today}){
  const [pages,setPages]=useState(['']),[message,setMessage]=useState(''),[opening,setOpening]=useState(false);
  const [weekly,setWeekly]=useState(false),[weeks,setWeeks]=useState('1');
  const after=pages.at(-1),end=operatingWeekEnd(day,today),q=new URLSearchParams();
  if(after)q.set('after',after);
  if(weekly)q.set('day',end);
  if(weekly&&weeks!=='1')q.set('weeks',weeks);
  const result=useSingleResult(api,base+'/my-time-targets'+(q.size?'?'+q:''),raw=>{
    if(raw.branch!==branch||!Array.isArray(raw.items)||(weekly&&(raw.day!==end||(weeks!=='1'&&raw.weeks!==Number(weeks)))))throw Error('Your saved target list could not be verified.');
    return [raw];
  },onFailure);
  const list=result.items[0];
  async function choose(item){
    setOpening(true);setMessage('');
    try{
      const current=await api.request(base+'/'+item.key+'/my-time-target');
      if(current.branch!==branch||current.key!==item.key||current.revision!==item.revision||current.minutes!==item.minutes){
        setMessage('This saved target changed. Review the refreshed list.');result.retry();
      }else onChoose({...current,historyWeeks:weekly&&weeks!=='1'?Number(weeks):null});
    }catch(error){setMessage(error.message);if(error.status===401||error.status===403)onFailure(error);}
    finally{setOpening(false);}
  }
  if(!list)return result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry saved targets</button></p>:<p role="status">Loading saved targets…</p>;
  return <section aria-label="Saved target list" className="operating-week-comparison">
    <button type="button" aria-pressed={weekly} onClick={()=>{setPages(['']);setMessage('');setWeekly(!weekly);setWeeks('1');}}>{weekly?'Show target list':'Compare my saved targets'}</button>
    {weekly&&<label>Saved target periods<select value={weeks} onChange={e=>{setPages(['']);setMessage('');setWeeks(e.target.value);}}>
      <option value="1">Two individual weeks</option>{[4,8,13].map(n=><option key={n} value={n}>Two {n}-week periods</option>)}</select></label>}
    {list.items.length&&weekly?<table><caption>{weeks==='1'?'Stays over target out of total measured · weeks ending':'Over target out of total observations · two '+weeks+'-week periods'}</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">Target (min)</th><th scope="col">{weeks==='1'?list.previousDay:list.items[0].previous.lastDay}</th><th scope="col">{list.day}</th></tr></thead>
      <tbody>{list.items.map(item=><tr key={item.key}><th scope="row"><button type="button" disabled={opening} onClick={()=>choose(item)}>{item.title}</button></th>
        <td>{item.minutes.toLocaleString()}</td>{[item.previous,item.selected].map(p=><td key={p.day??p.lastDay}>{p.total?p.above+' of '+p.total:'No observations'}</td>)}</tr>)}</tbody>
    </table>:list.items.length?<ul>{list.items.map(item=><li key={item.key}>
      <button type="button" disabled={opening} onClick={()=>choose(item)}>{item.title}</button> · {item.minutes.toLocaleString()} minutes
    </li>)}</ul>:<p>{after?'No more saved targets on this page.':weekly&&weeks!=='1'?'No saved targets with history available in this branch.':'You have no saved targets in this branch.'}</p>}
    {pages.length>1&&<button type="button" onClick={()=>setPages(pages.slice(0,-1))}>Previous saved targets</button>}
    {list.next&&<button type="button" onClick={()=>setPages([...pages,list.next])}>Next saved targets</button>}
    <button type="button" onClick={()=>{setPages(['']);setMessage('');result.retry();}}>Refresh saved targets</button>
    {message&&<p role="status">{message}</p>}
  </section>;
}
export default function SavedTimeTargetList(props){
  const [open,setOpen]=useState(false);
  return <details open={open} onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}><summary>My saved time targets</summary>
    {open&&<List {...props} onChoose={row=>{setOpen(false);props.onChoose(row);}}/>}
  </details>;
}
