import React from 'react';
import {GroupTable} from './GroupTables.jsx';

export default function BudgetDistribution({event,book}){
  const pool=event.result.pool;
  if(!pool?.allocations?.length)return null;
  const rows=pool.allocations.map(r=>({branch:book.branches.find(b=>b.id===r.branch)?.label??'Company-wide',
    department:r.department??'All departments',share:(r.weightBps/100).toFixed(2)+'%',
    annualCents:String(r.monthlyCents.reduce((sum,v)=>sum+BigInt(v),0n))}));
  return <section aria-label="Allocated overhead shares"><h4>{pool.line} · Budgeted distribution</h4>
    <GroupTable title="Allocated overhead shares" rows={rows} columns={[['branch','Branch'],['department','Department'],['share','Share'],['annualCents','Annual amount']]}/>
    <details><summary>Monthly allocated amounts</summary>{rows.map((row,i)=><GroupTable key={i} title={row.branch+' · '+row.department}
      rows={book.months.map((month,j)=>({month,amountCents:pool.allocations[i].monthlyCents[j]}))} columns={[['month','Month'],['amountCents','Allocated cost']]}/>)}</details>
  </section>;
}
