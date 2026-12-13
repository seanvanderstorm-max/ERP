import {proposalHash} from '../proposals/presentation.js';
import {loadBudget} from '../operating-budgets/service.js';
import {requireEvent as budgetEvent} from '../operating-budgets/model.js';
import {actualFor,approvedBudget} from '../operating-budgets/actual-source.js';
import {allocationResults} from '../operating-budgets/actual-dimensions.js';
import {conflict,corrupt,pin,type Env,type V} from './model.js';
export async function budgetProof(env:Env,raw:V,checkCurrent=false){
  const source=pin(raw),budget=await loadBudget(env.c,env.ctx,source.id,checkCurrent?undefined:source.revision),event=budgetEvent(budget,source,'attribute_actuals');
  const actual=actualFor(budget,env.book.month),approval=approvedBudget(budget).approval;
  if(!actual||!env.book.close||event.data.month!==env.book.month||event.result.actuals.sha256!==actual.sha256||
    proposalHash(actual.data.seal)!==proposalHash(env.book.close.seal))
    return conflict('Choose an attribution from the same entity, reporting month and exact sealed close.');
  const signed=event.data.distribution as V[];
  if(!signed.length)return conflict('The selected budget attribution was withdrawn.');
  if(checkCurrent&&allocationResults(budget,env.book.month).find(a=>a.data.account===event.data.account)?.sha256!==event.sha256)
    return conflict('Select the currently effective budget allocation for the matching company close.');
  const rows=signed.map(r=>{
    const center=(env.book.centers as V[]).find(x=>x.branchId===(r.branch??null)&&x.department===(r.department??null));
    if(!center)return conflict('Register a cost center matching every attributed branch and department.');
    return {center:center.code,amountCents:r.amountCents};
  });
  if(rows.reduce((n,r)=>n+BigInt(r.amountCents),0n)!==BigInt(event.result.allocatedCents))return corrupt();
  return {attribution:source,attributedBy:event.actor,account:event.data.account,reference:event.data.reference,rows,actual:event.result.actuals,
    seal:actual.data.seal,approvedBudget:approval,companyActualCents:event.result.companyActualCents};
}
