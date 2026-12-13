import {activeAllocations,allocation,reference,selectedAccount} from './allocation.js';
import {conflict,edition,note,requireEvent,rule,type V} from './model.js';
export function spreadShared(amount:bigint,weights:V[]){
  const sign=amount<0n?-1n:1n,absolute=amount*sign,total=weights.reduce((n,r)=>n+BigInt(r.weight),0n);
  const parts=weights.map(w=>{const n=absolute*BigInt(w.weight);return {center:String(w.center),n:n/total,remainder:n%total};});
  const extra=absolute-parts.reduce((n,r)=>n+r.n,0n);
  parts.sort((a,b)=>a.remainder===b.remainder?(a.center<b.center?-1:a.center>b.center?1:0):a.remainder>b.remainder?-1:1);
  for(let i=0;i<Number(extra);i++)parts[i]!.n++;
  return parts.sort((a,b)=>a.center<b.center?-1:a.center>b.center?1:0).map(r=>({center:r.center,amountCents:String(sign*r.n)}));
}
export const actions=[rule('P9DZ',(env,d)=>{
  const account=selectedAccount(env,d.account),driver=requireEvent(env,d.weights,'define_shared_weights');
  const current=env.history.findLast(e=>e.action==='define_shared_weights'&&e.data.code===driver.data.code);
  if(current?.sha256!==driver.sha256)return conflict('Choose the current saved driver edition for this allocation.');
  const previous=activeAllocations(env).get(account.code)?.result.accountAllocation,remaining=BigInt(previous?.unassignedCents??account.amountCents);
  if(remaining===0n)return conflict('This account has no remaining balance to distribute.');
  const ref=reference(d.reference),spread=spreadShared(remaining,driver.data.weights),slices=[...(previous?.slices??[]),
    ...spread.filter(r=>r.amountCents!=='0').map(r=>({...r,reference:ref,driver:edition(driver)}))];
  return {data:{account:account.code,weights:edition(driver),reference:ref,reason:note(d.reason)},result:{
    accountAllocation:allocation(env,account,slices,'shared_allocation',ref),spread,distributedCents:String(remaining),ordering:'largest_remainder_then_center_code'}};
})];
