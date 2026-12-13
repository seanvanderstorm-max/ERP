import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {field,history,operation,pin,reference,table,type Definition} from './journal.js';
import {financialCutoff} from './stock-value-math.js';
import {pinnedOperation,unused} from './common.js';
import {lineAccess} from './stock-payable-source.js';
import {moneyReview} from './stock-value-position.js';
import {signedCents} from './stock-controls.js';
import {movements,prepaid,prepaidBalance} from './p8cp.js';
const observe='observe_prepaid_control',reconcile='reconcile_prepaid_control';
export const actions:Definition[]=[
  {phase:'P8CS',action:observe,title:'Record the prepaid control balance',review:true,access:lineAccess,actionGrants:moneyReview,
    fields:[field('cutoff','Prepaid control cutoff','date'),field('account','External prepaid account','text'),field('controlCents','Branch prepaid control (USD)','signed-money'),field('reference','External report reference','text'),
      field('scope','Branch coverage and currency evidence','textarea')],async execute(env,d){
      const day=financialCutoff(d.cutoff),account=reference(d.account),ref=reference(d.reference),amount=signedCents(d.controlCents),identity=proposalHash([day,stockTextKey(account),stockTextKey(ref)]);
      await unused(env,observe,identity);
      return {status:'observed',data:{cutoff:day,account,reference:ref,controlCents:String(amount),scope:reference(d.scope)},result:{identity,cutoff:day,scopeBranchId:env.branchId,account,controlCents:String(amount),
        currency:'USD',summary:'Retained the branch prepaid control at '+day+'.'}};
    }},
  {phase:'P8CS',action:reconcile,title:'Reconcile prepaid schedules to control',review:true,access:lineAccess,actionGrants:moneyReview,
    fields:[operation('control','Prepaid control observation',observe,'observed'),field('review','Explanation or outstanding difference','textarea')],
    async execute(env,d){
      const c=await pinnedOperation(env,d.control,observe,'observed'),day=c.result.cutoff;
      if(c.actor===env.ctx.subject)return conflict('A second person must reconcile the external prepaid control.');
      await unused(env,reconcile,c.recordId);
      const sourceRows=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{result,effectiveDate}'<=$3 ORDER BY record_id",[env.branchId,prepaid,day]);
      const rows=[];let sum=0n;
      for(const row of sourceRows.rows){
        const s=(await history(env.c,env.branchId,row.record_id,1))[0]!.event,events=await movements(env,s.recordId,day),balance=prepaidBalance(BigInt(s.result.principalCents),events);
        sum+=balance;rows.push({schedule:pin(s),service:s.result.service,principalCents:s.result.principalCents,balanceCents:String(balance),movements:events.map(pin)});
      }
      const difference=BigInt(c.result.controlCents)-sum;
      return {status:'reconciled',data:{control:pin(c),review:reference(d.review)},result:{identity:c.recordId,cutoff:day,scopeBranchId:env.branchId,currency:'USD',rows,scheduleCents:String(sum),
        controlCents:c.result.controlCents,differenceCents:String(difference),disposition:difference===0n?'matched':'difference_recorded',summary:'Reconciled prepaid schedules against the same branch, currency and cutoff.'}};
    }}];
