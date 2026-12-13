import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import WeeklyObservationList,{duration} from './WeeklyObservationList.jsx';
import RecordWeekComparison from './RecordWeekComparison.jsx';

export default function WeeklyRecordSummary({api,onFailure,base,branch,measure,day,minutes,week,outcome,period,zone,matched}){
  const [page,setPage]=useState(0),[focus,setFocus]=useState(null),[visitPage,setVisitPage]=useState(0);
  const [draft,setDraft]=useState(''),[search,setSearch]=useState('');
  const [comparing,setComparing]=useState(false);
  const offset=focus?visitPage:page;
  const query=new URLSearchParams({day,minutes:String(minutes),week,outcome,offset:String(offset)});
  if(search&&!focus)query.set('search',search);
  const path=base+'/'+measure.key+'/time-target/records'+(focus?'/'+focus.recordId:'')+'?'+query;
  const result=useSingleResult(api,path,r=>{
    const countsMatch=focus?r.visits===focus.visits:search?r.search===search&&r.selectionVisits===matched:r.visits===matched;
    if(r.key!==measure.key||r.branch!==branch||r.day!==day||r.minutes!==minutes||r.week!==week||r.outcome!==outcome||r.offset!==offset||r.zone!==zone||r.ending!==period.day||r.cutoff!==period.cutoff||r.recordId!==focus?.recordId||!countsMatch||!Array.isArray(r.items))
      throw Error('The weekly record totals have changed. Reopen the weekly results to refresh them.');
    return [r];
  },onFailure);
  const data=result.items[0];
  const turn=focus?setVisitPage:setPage;
  return <section aria-label="Weekly record summary" style={{overflowWrap:'anywhere'}}>
    {measure.recordSearch&&!focus&&<form role="search" aria-label="Weekly records" onSubmit={e=>{e.preventDefault();setPage(0);setSearch(draft.trim());}}>
      <label>Find a record <input type="search" value={draft} maxLength={200} placeholder="Name, record ID or PO number" onChange={e=>setDraft(e.target.value)}/></label>
      <button type="submit">Search records</button>
      {(draft||search)&&<button type="button" onClick={()=>{setPage(0);setDraft('');setSearch('');}}>Clear search</button>}
    </form>}
    {focus&&<><button type="button" onClick={()=>{setComparing(false);setFocus(null);}}>Back to records</button><p><strong>{focus.purchaseOrderNumber&&focus.purchaseOrderNumber+' · '}{focus.label}</strong>{!comparing&&<> · {focus.visits} {focus.visits===1?'observation':'observations'}</>}</p>
      {measure.recordWeeks&&<button type="button" aria-expanded={comparing} onClick={()=>setComparing(!comparing)}>{comparing?'Return to filtered visits':'Compare this record across weeks'}</button>}</>}
    {comparing&&focus?<RecordWeekComparison {...{api,onFailure,base,branch,measure,day,minutes,zone,recordId:focus.recordId}}/>:!data?(result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry weekly records</button></p>:<p role="status">Loading weekly records…</p>):<>
      {focus?<WeeklyObservationList {...{api,onFailure,base,measure,offset,period,zone,items:data.items}}/>:<>
        <p role="status">{data.records.toLocaleString()} {data.records===1?'record':'records'} · {data.visits.toLocaleString()} {data.visits===1?'observation':'observations'}{search&&<> matching “{search}” · {matched.toLocaleString()} observations in this selection</>}</p>
        {data.records>0&&<ol aria-label="Records by total time over target" start={offset+1}>{data.items.map(r=><li key={r.recordId}>
          <button type="button" onClick={()=>{setVisitPage(0);setFocus(r);}}>{r.purchaseOrderNumber&&r.purchaseOrderNumber+' · '}{r.label||r.recordId}</button>
          <div>Record {r.recordId}</div>
          <div>{r.visits-r.over} within target · {r.over} over target</div>
          <div>Total time over target {duration(r.excessSeconds)} · Longest visit {duration(r.longestSeconds)}</div>
        </li>)}</ol>}
      </>}
      {offset>0&&<button type="button" onClick={()=>turn(offset-50)}>{focus?'Previous visits':'Previous records'}</button>}
      {data.next!==null&&<button type="button" onClick={()=>turn(data.next)}>{focus?'Next visits':'Next records'}</button>}
    </>}
  </section>;
}
