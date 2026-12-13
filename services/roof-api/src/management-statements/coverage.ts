import {activeAllocations} from './allocation.js';
import {sourceChart,totals} from './source-chart.js';
import {edition,type Env,type V} from './model.js';
export function coverage(env:Env){
  const chart=sourceChart(env),active=activeAllocations(env),rows=chart.rows.map(account=>{
    const record=active.get(account.code),allocation=record?.result.accountAllocation;
    const company=account.amountCents,allocated=allocation?.allocatedCents??'0',unassigned=String(BigInt(company)-BigInt(allocated));
    const status=!record?(company==='0'?'zero_without_gross_evidence':'unassigned'):unassigned==='0'?'supported':'partial';
    return {account:account.code,label:account.label,classification:account.classification,companyCents:company,allocatedCents:allocated,
      unassignedCents:unassigned,coverage:status,allocation:record?edition(record):null};
  });
  const side=(key:string)=>totals(rows.map((r:V)=>({classification:r.classification,amountCents:r[key]})));
  return {rows,totals:{company:chart.company,allocated:side('allocatedCents'),unassigned:side('unassignedCents')},
    incompleteAccounts:rows.filter(r=>r.coverage!=='supported').length,source:chart.seal};
}
