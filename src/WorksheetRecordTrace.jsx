import React, {useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {measured,effect} from './MovementTotals.jsx';
import MovementRecordList from './MovementRecordList.jsx';
import RecordWeekComparison from './RecordWeekComparison.jsx';
import {worksheetGroupLabels, worksheetGroups} from './worksheetComparison.mjs';

function GroupRecords(props) {
  const {api,onFailure,base,branch,measure,day,minutes,zone,file,group} = props;
  const [draft,setDraft] = useState(''), [search,setSearch] = useState('');
  const [offset,setOffset] = useState(0);
  const [focus,setFocus] = useState(null);
  const query = new URLSearchParams({day, minutes:String(minutes), group, offset:String(offset), worksheetSha256:file.sha256});
  if(search)query.set('search',search);
  const result = useSingleResult(api, base+'/'+measure.key+'/time-target/record-movement?'+query, row => {
    if (row.worksheet?.sha256 !== file.sha256 || !row.worksheet.canTrace || row.branch !== branch ||
        row.key !== measure.key || row.day !== day || row.minutes !== minutes || row.zone !== zone ||
        (search && (row.search !== search || !Number.isInteger(row.matches) || (row.worksheet.canSubtotal && row.matchedSubtotal?.n !== row.matches))) || row.group !== group || row.offset !== offset || !Array.isArray(row.items)) {
      throw Error('Reopen the worksheet comparison to check the current records.');
    }
    return [row];
  }, onFailure);
  const data = result.items[0];
  if (focus) return <>
    <button type="button" onClick={()=>setFocus(null)}>Back to contributing records</button>
    <h4>{focus.purchaseOrderNumber && focus.purchaseOrderNumber+' · '}{focus.label || focus.recordId}</h4>
    <RecordWeekComparison {...props} recordId={focus.recordId}/>
  </>;
  return <>
    {file.canSearch && <form role="search" aria-label="Search contributing records" onSubmit={e=>{
      e.preventDefault();setOffset(0);setSearch(draft.trim());
    }}>
      <label>Find a contributor <input type="search" maxLength={200} value={draft} placeholder="Name, record ID or PO number" onChange={e=>setDraft(e.target.value)} /></label>
      <button type="submit">Search contributors</button>
      {(draft || search) && <button type="button" onClick={()=>{setOffset(0);setDraft('');setSearch('');}}>Clear contributor search</button>}
    </form>}
    {!data ? (result.error ? <p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry current records</button></p>
    : <p role="status">Loading current records…</p>) : <>
    {search ? <p role="status">{data.matches.toLocaleString()} of {data.counts[group].toLocaleString()} current records match “{search}”.</p> :
    <p role="status">{data.counts[group].toLocaleString()} current {data.counts[group]===1?'record':'records'} in this group.</p>}
    {search && data.matchedSubtotal && <section aria-label="Matching contributor subtotal">
      <h4>Matching contributor subtotal</h4>
      {data.matches===0 ? <p>No matching records to total.</p> : <>
        <p>Week ending {data.previousDay} · {measured(data.matchedSubtotal.previousExcess,data.matchedSubtotal.previousVisits)}</p>
        <p>Week ending {data.day} · {measured(data.matchedSubtotal.selectedExcess,data.matchedSubtotal.selectedVisits)}</p>
        <p><strong>{effect(data.matchedSubtotal.contribution)}</strong> across {data.matches.toLocaleString()} matching {data.matches===1?'record':'records'}</p>
      </>}
    </section>}
    {search && data.outsideSearch && <details key={search}>
      <summary>Records outside this search ({data.outsideSearch.n.toLocaleString()})</summary>
      {data.outsideSearch.n===0 ? <p>No other records in this group.</p> : <>
        <p>Week ending {data.previousDay} · {measured(data.outsideSearch.previousExcess,data.outsideSearch.previousVisits)}</p>
        <p>Week ending {data.day} · {measured(data.outsideSearch.selectedExcess,data.outsideSearch.selectedVisits)}</p>
        <p>{effect(data.outsideSearch.contribution)} across the remaining records.</p>
      </>}
    </details>}
    <MovementRecordList {...{data,offset,setOffset,setFocus}}/></>}
  </>;
}

export default function WorksheetRecordTrace({differences,...props}) {
  const [group,setGroup] = useState(null);
  const changed = new Set(differences.map(d=>d.group));
  const choices = worksheetGroups.slice(1).filter((id,i)=>changed.has(worksheetGroupLabels[0]) || changed.has(worksheetGroupLabels[i+1]));
  return <section aria-label="Trace worksheet differences">
    {group ? <>
      <button type="button" onClick={()=>setGroup(null)}>Back to worksheet differences</button>
      <h4>{worksheetGroupLabels[worksheetGroups.indexOf(group)]} · Current records</h4>
      <GroupRecords key={group} {...props} group={group}/>
    </> : <>
      <h4>Trace worksheet differences</h4>
      {changed.has(worksheetGroupLabels[0]) && <p>The overall total includes all five groups. Choose one to inspect its current records.</p>}
      {choices.map(id=><button key={id} type="button" onClick={()=>setGroup(id)}>Inspect records · {worksheetGroupLabels[worksheetGroups.indexOf(id)]}</button>)}
    </>}
  </section>;
}
