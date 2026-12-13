import BudgetOutlook from './BudgetOutlook.jsx';
import React from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {OperatingStatement} from './BudgetProjection.jsx';

export default function BudgetReviewBasis({detail,values,action}){
  const pins=Object.values(values).filter(v=>v&&typeof v==='object'&&v.id===detail?.workbook.id&&v.sha256);
  const lookup=pin=>pin&&detail.history.find(e=>e.workbookId===pin.id&&e.revision===pin.revision&&e.sha256===pin.sha256);
  const selected=pins.map(lookup).find(Boolean);
  if(!selected)return null;
  const submit=selected.action==='submit_budget'?selected:lookup(selected.data.submission);
  const calculated=selected.action==='calculate_budget'?selected:lookup(submit?.data.report);
  if(selected.action==='build_rolling_outlook'&&action==='explain_variance')return <p>Selected outlook through {selected.result.throughMonth} · Edition {selected.revision}</p>;
  const report=calculated?.result.report;
  if(selected.action==='build_rolling_outlook'&&action==='approve_outlook')return <aside aria-label="Outlook selected for approval">
    <p>Outlook edition {selected.revision} · Actuals through {selected.result.throughMonth}</p>
    <p>Full-year profit <strong>{showCents(selected.result.netIncomeCents)}</strong> · Profit impact <strong>{showCents(selected.result.profitImpactCents)}</strong></p>
    <details><summary>Inspect selected outlook before approval</summary><BudgetOutlook event={selected}/>
      {detail.history.filter(e=>e.action==='explain_variance'&&e.data.outlook.sha256===selected.sha256).map(e=>
        <p key={e.sha256}>Edition {e.revision} · {e.data.month} · {e.data.account} · {e.data.explanation}</p>)}</details></aside>;
  if(!report)return null;
  return <aside aria-label="Figures selected for review"><p>{report.periodStart} – {report.periodEnd} · Calculated edition {calculated.revision}</p>
    {report.lines?.length===0&&<p>This edition contains no budget lines. Approving it will establish a zero-dollar baseline.</p>}
    <p>Annual revenue <strong>{showCents(report.totals.incomeCents)}</strong> · Operating profit <strong>{showCents(report.totals.netIncomeCents)}</strong></p>
    <details><summary>Inspect selected budget before saving</summary><OperatingStatement report={report} title="Selected budget figures"/></details>
  </aside>;
}
