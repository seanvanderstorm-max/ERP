import React,{useState} from 'react';
import MovementRecordList from './MovementRecordList.jsx';
import {useSingleResult} from './useSingleResult.mjs';
import RecordWeekComparison from './RecordWeekComparison.jsx';
import MovementTotals from './MovementTotals.jsx';
import WeeklyWorksheetCheck from './WeeklyWorksheetCheck.jsx';
import WeeklyWorksheetDownload from './WeeklyWorksheetDownload.jsx';

const groups=[
  ['increased','Time over target increased'],['decreased','Time over target decreased'],['unchanged','Same time over target'],
  ['selected_only','Observed only in selected week'],['previous_only','Observed only in previous week']
];
export default function RecordMovement(props){
  const {api,onFailure,base,branch,measure,day,minutes,zone}=props;
  const [group,setGroup]=useState('increased'),[offset,setOffset]=useState(0),[focus,setFocus]=useState(null);
  const [showTotals,setShowTotals]=useState(false);
  const query=new URLSearchParams({day,minutes:String(minutes),group,offset:String(offset)});
  if(showTotals)query.set('totals','1');
  const result=useSingleResult(api,base+'/'+measure.key+'/time-target/record-movement?'+query,r=>{
    if(r.branch!==branch||r.key!==measure.key||r.day!==day||r.zone!==zone||r.minutes!==minutes||r.group!==group||r.offset!==offset||!Array.isArray(r.items))
      throw Error('The records could not be matched to these weeks.');
    if(showTotals){
      const sum=r.reconciliation?.all,previous=props.previous,selected=props.selected;
      if(!sum||r.previousDay!==previous.day||(sum.previousVisits??0)!==previous.total||(sum.selectedVisits??0)!==selected.total||
        sum.previousExcess!==previous.combinedExcessSeconds||sum.selectedExcess!==selected.combinedExcessSeconds)
        throw Error('The totals have changed. Reopen the time target review to refresh both weeks.');
    }
    return [r];
  },onFailure);
  const data=result.items[0];
  return <section aria-label="Weekly record movement" style={{overflowWrap:'anywhere'}}>
    {focus?<><button type="button" onClick={()=>setFocus(null)}>Back to record changes</button>
      <h4>{focus.purchaseOrderNumber&&focus.purchaseOrderNumber+' · '}{focus.label||focus.recordId}</h4>
      <RecordWeekComparison {...props} recordId={focus.recordId}/>
    </>:<>
      {measure.movementTotals&&<button type="button" aria-expanded={showTotals} onClick={()=>setShowTotals(!showTotals)}>{showTotals?'Return to record changes':'Reconcile weekly totals'}</button>}
      {!showTotals&&<label>Record change <select value={group} onChange={e=>{setOffset(0);setGroup(e.target.value);}}>
        {groups.map(([id,label])=><option key={id} value={id}>{label}{data?' ('+data.counts[id].toLocaleString()+')':''}</option>)}
      </select></label>}
      {!data?(result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Retry record changes</button></p>:<p role="status">Comparing records…</p>):showTotals?<><MovementTotals measureKey={measure.key} values={data.reconciliation} groups={groups} previousDay={data.previousDay} day={day} onChoose={id=>{setGroup(id);setOffset(0);setShowTotals(false);}}/>
        {data.worksheet&&<WeeklyWorksheetDownload key={data.worksheet.sha256} {...{api,onFailure,base,measure,day,minutes,file:data.worksheet}}/>}
        {data.worksheet?.canCompare&&<WeeklyWorksheetCheck key={data.worksheet.sha256} {...{api,onFailure,base,branch,zone,measure,day,minutes,file:data.worksheet}}/>}</>:<>
        <p role="status">{data.counts[group].toLocaleString()} {data.counts[group]===1?'record':'records'} · Weeks ending {data.previousDay} and {day}</p>
        <MovementRecordList {...{data,offset,setOffset,setFocus}}/>
      </>}
    </>}
  </section>;
}
