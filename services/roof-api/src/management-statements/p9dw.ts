import {proposalHash} from '../proposals/presentation.js';
import {activeAllocations,allocation,directSlices,selectedAccount} from './allocation.js';
import {budgetProof} from './budget-proof.js';
import {conflict,corrupt,note,rule} from './model.js';
export const actions=[rule('P9DW',async(env,d)=>{
  const proof=await budgetProof(env,d.attribution,true),account=selectedAccount(env,proof.account);
  if(proof.companyActualCents!==account.amountCents)return corrupt();
  const active=activeAllocations(env).get(account.code);
  if(active?.data.attribution?.sha256===proof.attribution.sha256)return conflict('This budget edition is already in use for the account.');
  const slices=directSlices(env,account,proof.rows,proof.reference);
  return {data:{attribution:proof.attribution,reason:note(d.reason)},result:{proof,accountAllocation:allocation(env,account,slices,'budget_attribution',proof.reference)}};
},async(env,e)=>{
  const proof=await budgetProof(env,e.data.attribution);
  if(proposalHash(proof)!==proposalHash(e.result.proof))return corrupt();
})];
