import {allocation,directSlices,reference,selectedAccount} from './allocation.js';
import {note,rule} from './model.js';
export const actions=[rule('P9DU',(env,d)=>{
  const account=selectedAccount(env,d.account),source=reference(d.reference);
  const slices=directSlices(env,account,d.allocations,source,d.zeroActivity),saved=allocation(env,account,slices,d.zeroActivity?'documented_zero':'direct',source);
  return {data:{account:account.code,allocations:slices.map(({center,amountCents})=>({center,amountCents})),reference:source,
    ...(d.zeroActivity?{zeroActivity:d.zeroActivity}:{}),reason:note(d.reason)},result:{accountAllocation:saved}};
})];
