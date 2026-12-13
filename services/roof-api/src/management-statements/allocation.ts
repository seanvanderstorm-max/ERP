import {editable} from './source-close.js';
import {sourceChart} from './source-chart.js';
import {bad,cents,code,conflict,edition,exact,note,type Env,type V} from './model.js';
export function selectedAccount(env:Env,value:unknown){
  editable(env);const chart=sourceChart(env);
  if(chart.chartSha256!==env.book.chartSha256)return conflict('Inspect the sealed company accounts before attributing them.');
  const key=code(value),row=chart.rows.find(r=>r.code===key);
  if(!row)return bad('Choose an account in the sealed company income statement.');
  return row;
}
export function centerFor(env:Env,value:unknown){
  const key=code(value),center=(env.book.centers as V[]).find(r=>r.code===key);
  if(!center)return bad('Choose a registered cost center.');return center;
}
export function activeAllocations(env:Env){
  const active=new Map<string,V>();
  for(const e of env.history){
    if(e.result.accountAllocation)active.set(e.data.account??e.result.accountAllocation.account,e);
    if(e.action==='withdraw_management_allocation'){
      const restored=e.result.restored;
      if(restored)active.set(e.data.account,env.history[restored.revision-1]!);else active.delete(e.data.account);
    }
  }
  return active;
}
export function allocation(env:Env,account:V,slices:V[],method:string,sourceReference:string){
  const previous=activeAllocations(env).get(account.code),value=slices.reduce((n,r)=>n+BigInt(r.amountCents),0n);
  return {account:account.code,classification:account.classification,companyCents:account.amountCents,
    allocatedCents:String(value),unassignedCents:String(BigInt(account.amountCents)-value),slices,method,sourceReference,
    predecessor:previous?edition(previous):null,seal:env.book.close.seal};
}
export function directSlices(env:Env,account:V,arr:unknown,reference:string,zero?:unknown){
  if(!Array.isArray(arr))return bad('Enter the cost center allocations.');
  const total=BigInt(account.amountCents),seen=new Set<string>();
  if(zero!==undefined&&(zero!=='confirmed_no_gross_activity'||total!==0n||arr.length))return bad('Zero gross activity applies only to a zero account with no allocated lines.');
  if(!arr.length&&zero!=='confirmed_no_gross_activity')return bad('Enter an allocation or explicitly attest documented zero gross activity.');
  const slices=arr.map(raw=>{
    exact(raw,['center','amountCents']);
    const center=centerFor(env,raw.center).code,amount=BigInt(cents(raw.amountCents,true));
    if(seen.has(center)||amount*total<=0n)return bad('Direct amounts must follow the company balance sign and use each cost center once.');
    seen.add(center);return {center,amountCents:String(amount),reference};
  });
  const assigned=slices.reduce((n,r)=>n+BigInt(r.amountCents),0n);
  if(total>=0n?assigned>total:assigned<total)return conflict('Direct allocations exceed the signed company account balance.');
  return slices;
}
export const reference=(v:unknown)=>note(v);
