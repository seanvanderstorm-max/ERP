import {proposalHash} from '../proposals/presentation.js';
import {actualFor,approvedBudget,closeActuals,fiscalMonth} from './actual-source.js';
import {conflict,corrupt,edition,note,pin,rule,type Rule,type V} from './model.js';

export const actions:Rule[]=[rule('P9BZ',async(env,d)=>{
  const period=fiscalMonth(env,d.month),seal=pin(d.seal);
  approvedBudget(env);
  const previous=actualFor(env,period);
  if(env.history.some(e=>e.action==='attach_sealed_actuals'&&e.data.month===period&&e.data.seal.id===seal.id&&e.data.seal.revision>=seal.revision))
    return conflict('That source already has an equal or later seal attached for this month.');
  const snapshot=await closeActuals(env,seal,period);
  for(const row of snapshot.rows){
    const account=env.book.accounts.find((a:V)=>a.code===row.code);
    if(account&&account.classification!==row.classification)return conflict('Source classification differs for budget account '+row.code+'.');
  }
  return {data:{month:period,seal,reason:note(d.reason)},result:{...snapshot,supersedes:previous?edition(previous):null}};
},async(env,e)=>{
  const snapshot=await closeActuals(env,e.data.seal,e.data.month);
  const {supersedes,...saved}=e.result;
  if(proposalHash(saved)!==proposalHash(snapshot))return corrupt();
})];
