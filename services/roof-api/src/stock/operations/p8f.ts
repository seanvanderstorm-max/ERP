import {conflict} from '../count-journal.js';
import {asAmounts,decimal,effect,position,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {amount,field,operation,pin,reason,reference,type Definition} from './journal.js';
const propose='propose_quantity_adjustment';
export const actions:Definition[]=[{
  phase:'P8F',action:propose,title:'Propose a quantity adjustment',
  fields:[operation('adjudication','Resolved count','adjudicate_recounts','resolved'),field('bookQuantity','Prior book quantity','decimal'),
    field('bookReference','Book evidence reference','text'),field('reason','Adjustment reason','textarea')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.adjudication,'adjudicate_recounts','resolved'),prior=amount(d.bookQuantity);
    const old=await position(env,a.stockId),day=a.result.countDate;
    if(old.quantities&&(old.quantities.physical!==prior||day<old.date!))return conflict('The prior quantity or date differs from the current stock register.');
    await unused(env,propose,a.sha256);
    const target=a.result.selectedQuantities,delta=decimal(scaled(target.physical)-scaled(prior));
    return {stockId:a.stockId,status:'pending',data:{adjudication:pin(a),bookQuantity:prior,bookReference:reference(d.bookReference),reason:reason(d.reason)},
      result:{identity:a.sha256,previousQuantity:prior,verifiedQuantity:target.physical,delta,countDate:day,target,summary:'Proposed physical change of '+delta+'.'}};
  }
},{
  phase:'P8F',action:'approve_quantity_adjustment',title:'Authorize a quantity adjustment',review:true,
  fields:[operation('proposal','Adjustment proposal',propose,'pending'),field('reason','Authorization reason','textarea')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.proposal,propose,'pending');
    if(a.actor===env.ctx.subject)return conflict('An independent person must authorize the adjustment.');
    const prior=await position(env,a.stockId);
    if(prior.quantities&&prior.quantities.physical!==a.result.previousQuantity)return conflict('The stock register changed after this proposal.');
    const applied=await effect(env,a.stockId,a.result.countDate,'set',asAmounts(a.result.target));
    return {prior:a,status:'authorized',data:{proposal:pin(a),adjudication:a.data.adjudication,reason:reason(d.reason)},result:{...applied,
      previousQuantity:a.result.previousQuantity,verifiedQuantity:a.result.verifiedQuantity,delta:a.result.delta,authorizedQuantity:applied.quantities.physical,
      summary:'Authorized '+a.result.delta+' to reach '+applied.quantities.physical+' physically held.'}};
  }
}];
