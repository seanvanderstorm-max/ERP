import {activeAllocations,selectedAccount} from './allocation.js';
import {conflict,edition,note,pin,rule} from './model.js';
export const actions=[rule('P9EA',(env,d)=>{
  const account=selectedAccount(env,d.account),target=pin(d.allocation),current=activeAllocations(env).get(account.code);
  if(!current||current.workbookId!==target.id||current.revision!==target.revision||current.sha256!==target.sha256)
    return conflict('Withdraw the exact current allocation for this account.');
  const restored=current.result.accountAllocation.predecessor;
  return {data:{account:account.code,allocation:edition(current),reason:note(d.reason)},result:{restored,withdrawn:target,
    restoredAmountCents:restored?env.history[restored.revision-1]!.result.accountAllocation.allocatedCents:'0'}};
})];
