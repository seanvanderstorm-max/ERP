import React,{useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {words} from './CashForecastFields.jsx';
import CashReproduction from './CashReproduction.jsx';
import CashForecastExport from './CashForecastExport.jsx';
import CashExceptionList from './CashExceptionList.jsx';
import CashRollSummary from './CashRollSummary.jsx';
import CashVarianceReport from './CashVarianceReport.jsx';
import CashSnapshotReview from './CashSnapshotReview.jsx';
import CashConfidenceTable from './CashConfidenceTable.jsx';
import CashFloorReport from './CashFloorReport.jsx';
import CashOutlayBreakdown from './CashOutlayBreakdown.jsx';
import ForecastInvoiceTrace from './ForecastInvoiceTrace.jsx';
import CashSupplierSchedule from './CashSupplierSchedule.jsx';

function CashAttribution({rows}){
 if(!rows?.length)return null;
 return <details><summary>Job and unassigned cash control</summary><table aria-label="Weekly cash assignment control"><thead><tr>{['Week','Direction','Assigned to jobs','Unassigned','Company forecast'].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.start+r.direction}><th>{r.start}</th><td>{r.direction}</td>{[r.assignedCents,r.unassignedCents,r.controlCents].map((v,i)=><td key={i}>{showCents(v)}</td>)}</tr>)}</tbody></table></details>;
}
export function CashFlowRegister({plan,history,api,onFailure}){
  const [term,setTerm]=useState(''),[direction,setDirection]=useState(''),[rows,setRows]=useState(25);
  const [opened,setOpened]=useState('');
  const lines=plan.lines??[];
  const filtered=lines.filter(line=>(!direction||line.direction===direction)&&
    [line.label,line.date,line.category,line.confidence,line.payer,line.sourceKind].some(v=>words(v).toLowerCase().includes(term.trim().toLowerCase())));
  const selected=filtered.find(line=>line.id===opened);
  const event=selected&&history.findLast(e=>e.result?.changes?.some(change=>change.id===selected.id));
  return <section aria-label="Planned cash activity"><h3>Planned cash activity</h3>
    {!lines.length?<p>No receipts or payments are scheduled.</p>:<>
      <div className="cash-fields"><label>Find cash items<input type="search" value={term} onChange={e=>{setTerm(e.target.value);setRows(25);setOpened('');}}/></label>
        <label>Show receipts or payments<select value={direction} onChange={e=>{setDirection(e.target.value);setRows(25);setOpened('');}}>
          <option value="">Receipts and payments</option><option value="inflow">Receipts</option><option value="outflow">Payments</option></select></label></div>
      <div className="cash-week-scroll" role="region" aria-label="Scheduled items" tabIndex="0"><table aria-label="Forecast cash items">
        <thead><tr>{['Cash item','Cash date','Category','Confidence','Cash in','Cash out','Source'].map(k=><th key={k} scope="col">{k}</th>)}</tr></thead>
        <tbody>{filtered.slice(0,rows).map(line=><tr key={line.id}><th scope="row">{line.label}</th><td>{line.date}</td><td>{words(line.category)}</td>
          <td>{words(line.confidence)}</td><td>{line.direction==='inflow'?showCents(line.amountCents):'—'}</td>
          <td>{line.direction==='outflow'?showCents(line.amountCents):'—'}</td><td><button className="text-button" type="button"
            aria-label={'View source for '+line.label} onClick={()=>setOpened(line.id)}>View source</button></td></tr>)}</tbody></table></div>
      {!filtered.length&&<p role="status">No matching cash items.</p>}
      {filtered.length>rows&&<button type="button" className="text-button" onClick={()=>setRows(n=>n+25)}>Load more cash items</button>}
      {selected&&<section aria-label="Cash item source"><h4>{selected.label}</h4><p>{words(selected.sourceKind)} · {showCents(selected.amountCents)} · {selected.date}</p>
        {event&&<p>{words(event.action)} · Edition {event.revision}{event.data?.reason?' · '+event.data.reason:''}</p>}
        {selected.sourceKind==='invoice'&&selected.source&&<ForecastInvoiceTrace planId={plan.id} key={selected.id} {...{api,history,lines,onFailure}} line={selected}/>}
        {selected.source&&<dl className="cash-values">{Object.entries(selected.source).filter(([,v])=>v!=null&&typeof v!=='object').map(([k,v])=><React.Fragment key={k}>
          <dt>{words(k)}</dt><dd>{String(v)}</dd></React.Fragment>)}</dl>}
        <button type="button" className="text-button" onClick={()=>setOpened('')}>Close cash item source</button></section>}
    </>}
  </section>;
}

export default function CashPlanDetails({detail,api,forms,onFailure}){
  const {plan,history}=detail;
  return <><CashAttribution rows={detail.cashAttribution}/><CashOutlayBreakdown {...{plan}}/><CashFloorReport {...{plan}}/><CashConfidenceTable {...{plan}}/><CashSnapshotReview {...{history}}/><CashVarianceReport {...{history}}/><CashRollSummary {...{history}}/><CashExceptionList {...{history}}/><CashForecastExport {...{api,history,forms,onFailure}}/><CashReproduction {...{api,history,onFailure}}/><CashFlowRegister {...{plan,history,api,onFailure}}/><CashSupplierSchedule plan={plan}/></>;
}
