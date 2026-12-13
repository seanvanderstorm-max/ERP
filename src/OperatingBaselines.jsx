import RevisionTrace from './BaselineRevisionTrace.jsx';
import OperatingWeekComparison from './OperatingWeekComparison.jsx';
import SavedTimeTargetList from './SavedTimeTargetList.jsx';
import React, {useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';

const hours = value => Number(value).toLocaleString(undefined,{maximumFractionDigits:2});
const statusLabel = value => value.replaceAll('_',' ');
function Feedback({result}){
  return result.error ? <p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry report</button></p>
    : <p role="status">Loading operating measures…</p>;
}
function Result({api,onFailure,base,measure,day}){
  const [page,setPage]=useState({offset:0,observed:null});
  const qs=new URLSearchParams({day,offset:String(page.offset)});
  if(page.observed) qs.set('observed',page.observed);
  const result=useSingleResult(api,base+'/'+measure.key+'?'+qs,r=>{
    if(r.key!==measure.key||r.day!==day||!Array.isArray(r.items))throw Error('The selected operating measure could not be verified.');
    return [r];
  },onFailure);
  const report=result.items[0];
  if(!report)return <Feedback result={result}/>;
  const localTime=value=>new Date(value).toLocaleString(undefined,{timeZone:report.zone});
  return <section aria-label="Operating measure result"><h3>{measure.title}</h3>
    <p>{report.to?'Completed stays from '+statusLabel(report.from)+' to '+statusLabel(report.to)+' during the seven days ending '+day:
      'Records still '+statusLabel(report.from)+' at the cutoff'}. Times use {report.zone}.</p>
    <p>Measured through {localTime(report.cutoff)} · {report.count} {report.to?'completed stays':'open records'}</p>
    {report.count>0?<><p>Median {hours(report.medianHours)} hours · Longest {hours(report.longestHours)} hours</p>
      <ol start={page.offset+1}>{report.items.map(row=><li key={row.recordId+'-'+row.revision}>
        <strong>{row.purchaseOrderNumber && <>{row.purchaseOrderNumber} · </>}{row.label}</strong> · {hours(row.hours)} hours
        <br/>Record {row.recordId} · Revision {row.revision}{row.endRevision?' to '+row.endRevision:''}
        <br/>{localTime(row.entered)} {row.ended?'to '+localTime(row.ended):'through cutoff'}
        <RevisionTrace {...{api,onFailure,base,measure,row,report}}/>
      </li>)}</ol>
      {page.offset>0&&<button type="button" onClick={()=>setPage({offset:Math.max(0,page.offset-50),observed:report.observed})}>Previous records</button>}
      {report.next!==null&&<button type="button" onClick={()=>setPage({offset:report.next,observed:report.observed})}>Next records</button>}
    </>:<p>No matching records for this measure and cutoff.</p>}
  </section>;
}
function Measures({api,onFailure,branch}){
  const base='/v1/branches/'+branch+'/operating-baselines';
  const catalog=useSingleResult(api,base,r=>{
    if(r.branch!==branch||!Array.isArray(r.measures))throw Error('Operating measures could not be loaded.');
    return [r];
  },onFailure);
  const [selected,setSelected]=useState(''),[chosenDay,setDay]=useState('');
  const [saved,setSaved]=useState(null);
  const data=catalog.items[0];
  if(!data)return <Feedback result={catalog}/>;
  if(!data.measures.length)return <p>No operating measures are available for your role in this branch.</p>;
  const measure=data.measures.find(m=>m.key===selected)??data.measures[0],day=chosenDay||data.today;
  return <>{data.measures.some(m=>m.timeTarget)&&<SavedTimeTargetList key={day} {...{api,onFailure,branch,base,day}} today={data.today}
    onChoose={row=>{setSelected(row.key);setSaved({...row,launch:crypto.randomUUID()});}}/>}
    <label>Operating measure<select aria-label="Operating measure" value={measure.key} onChange={e=>{setSaved(null);setSelected(e.target.value);}}>
    {[...new Set(data.measures.map(m=>m.group))].map(group=><optgroup key={group} label={group}>
      {data.measures.filter(m=>m.group===group).map(m=><option key={m.key} value={m.key}>{m.title}</option>)}
    </optgroup>)}</select></label><label>Operating cutoff date<input type="date" value={day} max={data.today} onChange={e=>setDay(e.target.value)}/></label>
    {measure.comparison&&<OperatingWeekComparison key={'weeks'+measure.key+day+(saved?.launch??'')} {...{api,onFailure,base,branch,measure,day}} today={data.today} initialMinutes={saved?.minutes??null} initialWeeks={saved?.historyWeeks??null}
      renderRecords={detailDay=><Result {...{api,onFailure,base,measure}} day={detailDay}/>}/>}
    <Result key={measure.key+day} {...{api,onFailure,base,measure,day}}/></>;
}
export default function OperatingBaselines({api,ctx,onFailure,scope}){
  const [open,setOpen]=useState(false),[selection,setSelection]=useState('');
  const branches=(scope.branches??[]).filter(b=>!b.disabledAt&&ctx.branchIds.includes(b.id));
  if(!ctx.grants.includes('jobs:read')||!branches.length)return null;
  const branch=branches.some(b=>b.id===selection)?selection:branches[0].id;
  return <details className="card padded" onToggle={e=>setOpen(e.currentTarget.open)}><summary>Operating baselines</summary>
    {open&&<><label>Operating branch<select value={branch} onChange={e=>setSelection(e.target.value)}>
      {branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <Measures key={branch} {...{api,onFailure,branch}}/></>}
  </details>;
}
