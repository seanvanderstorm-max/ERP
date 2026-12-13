import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {field,operation,pin,reference,type Definition} from './journal.js';
import {financialCutoff} from './stock-value-math.js';
import {pinnedOperation,unused} from './common.js';
import {financialRead,moneyReview} from './stock-value-position.js';
import {branchStock,signedCents} from './stock-controls.js';
const observe='observe_stock_gl_control',reconcile='reconcile_stock_gl_control';
export const actions:Definition[]=[
  {phase:'P8BM',action:observe,title:'Record an external inventory control',review:true,access:financialRead,actionGrants:moneyReview,
    fields:[field('cutoff','Control cutoff','date'),field('account','Control account or account set','text'),field('amountCents','Branch inventory control (USD)','signed-money'),
      field('reference','External control reference','text'),field('scope','Branch scope and source evidence','textarea')],
    async execute(env,d){
      const cutoff=financialCutoff(d.cutoff),account=reference(d.account),ref=reference(d.reference),amount=signedCents(d.amountCents);
      const identity=proposalHash([cutoff,account.toUpperCase(),ref.toUpperCase()]);await unused(env,observe,identity);
      return {status:'observed',data:{cutoff,account,reference:ref,scope:reference(d.scope),amountCents:String(amount)},
        result:{identity,cutoff,account,scopeBranchId:env.branchId,currency:'USD',controlCents:String(amount),reference:ref,scopeBasis:'all_owned_inventory_in_branch',
          summary:'Observed '+account+' inventory control for this branch at '+cutoff+'.'}};
    }},
  {phase:'P8BM',action:reconcile,title:'Reconcile branch stock to an external control',review:true,access:financialRead,actionGrants:moneyReview,
    fields:[operation('control','Observed inventory control',observe,'observed'),field('review','Independent scope review','textarea')],
    async execute(env,d){
      const control=await pinnedOperation(env,d.control,observe,'observed');
      if(control.actor===env.ctx.subject)return conflict('A second controller must reconcile this external observation.');
      await unused(env,reconcile,control.recordId);
      const rows=await branchStock(env,control.result.cutoff),total=rows.reduce((s,r)=>s+BigInt(r.valueCents),0n),difference=BigInt(control.result.controlCents)-total;
      const gaps=rows.filter(r=>r.quantityDifference!=='0').length;
      return {status:'reconciled',data:{control:pin(control),review:reference(d.review)},result:{identity:control.recordId,cutoff:control.result.cutoff,account:control.result.account,
        scopeBranchId:env.branchId,currency:'USD',controlCents:control.result.controlCents,stockValueCents:String(total),differenceCents:String(difference),unvaluedPositions:gaps,rows,
        disposition:difference===0n&&!gaps?'matched':'needs_review',summary:'Compared the observed external inventory control with the documented branch stock value.'}};
    }}];
