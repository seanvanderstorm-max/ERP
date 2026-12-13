import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';

const columns=[['month','Fiscal month'],['incomeCents','Revenue'],['costOfSalesCents','Direct cost'],['grossProfitCents','Gross profit'],['margin','Gross margin'],['expenseCents','Operating expense'],['netIncomeCents','Operating profit'],['capexCents','Capital outlay']];
function margin(bps){
  if(bps==null)return '—';
  const n=BigInt(bps),abs=n<0n?-n:n;
  return (n<0n?'−':'')+String(abs/100n)+'.'+String(abs%100n).padStart(2,'0')+'%';
}
function BudgetAssignmentControl({rows}){
 const groups=new Map();for(const r of rows){const cls=r.classification??'Other',v=groups.get(cls)??[0n,0n];v[r.jobId?0:1]+=BigInt(r.amountCents);groups.set(cls,v);}
 return <table aria-label="Budget assignment control by account class"><thead><tr>{['Account class','Assigned to jobs','Unassigned to a job','Class total'].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{[...groups].map(([c,v])=><tr key={c}><th>{c}</th>{[...v,v[0]+v[1]].map((n,i)=><td key={i}>{showCents(String(n))}</td>)}</tr>)}</tbody></table>;
}
export function OperatingStatement({report,title}){
  const totals=report.totals??report;
  const months=report.months.map(m=>({...m,margin:margin(m.grossMarginBps)}));
  return <section aria-label={title}><h4>{title}</h4>
    <div className="group-table"><table aria-label={title+' totals'}><thead><tr><th scope="col">Annual figures</th><th scope="col">Amount or rate</th></tr></thead>
      <tbody>{columns.slice(1).filter(([key])=>key==='margin'||totals[key]!=null).map(([key,label])=><tr key={key}><th scope="row">{label}</th><td data-money>{key==='margin'?margin(totals.grossMarginBps):showCents(totals[key])}</td></tr>)}</tbody></table></div>
    <GroupTable title={title+' by month'} rows={months} columns={columns.filter(([key])=>months.some(m=>m[key]!=null))}/>
    {report.months.some(m=>m.grossMarginBps==null)&&<p>A dash in gross margin indicates a month with zero revenue.</p>}
    {report.months.map(month=>Array.isArray(month.rows)&&month.rows.length>0&&<details key={month.month}><summary>{month.month} account detail</summary>
      <BudgetAssignmentControl rows={month.rows}/><GroupTable title={month.month+' budget accounts'} rows={month.rows} columns={[['code','Account'],['classification','Classification'],['branch','Branch'],['department','Department'],['amountCents','Amount']]}/>
    </details>)}
  </section>;
}
export default function BudgetProjection({event}){
  const report=event.result.report;
  return report?.months&&<OperatingStatement report={report} title="Calculated operating budget"/>;
}
