import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {date,field,history,operation,pin,reference,table,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {billIdentity} from './p8cd.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {moneyReview} from './stock-value-position.js';
import {cents} from './stock-value-math.js';
import {movements,prepaid,prepaidBalance} from './p8cp.js';
const terminate='terminate_prepaid_expense';
export const actions:Definition[]=[{phase:'P8CR',action:terminate,title:'Resolve a prepaid cancellation and supplier credit',review:true,access:lineAccess,actionGrants:moneyReview,
  fields:[operation('schedule','Prepaid schedule',prepaid,'open'),field('credit','Cancellation credit line','payable-credit'),field('amountCents','Supported refund (USD)','money'),
    field('effectiveDate','Termination date','date'),field('evidence','Cancellation and settlement terms','textarea')],
  async execute(env,d){
    const s=await pinnedOperation(env,d.schedule,prepaid,'open'),day=date(d.effectiveDate),credit=await payableLine(env,d.credit,'credit','prepaid'),amount=cents(d.amountCents);
    if(credit.vendorId!==s.result.vendorId||credit.jobId!==s.result.jobId||day<credit.date||day<s.result.effectiveDate)return conflict('Select a credit from the same supplier and job through the termination date.');
    await unused(env,terminate,s.recordId);
    const events=await movements(env,s.recordId),balance=prepaidBalance(BigInt(s.result.principalCents),events);
    if(events.some(e=>e.result.effectiveDate>day)||balance<=0n||amount<=0n||amount>balance)return conflict('The termination must follow previous expense recognition and fit the remaining schedule.');
    const creditKey=billIdentity(credit.pin),claims=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND revision=1 AND event#>>'{result,creditKey}'=$2",[env.branchId,creditKey]);
    let used=0n;for(const claim of claims.rows){const e=(await history(env.c,env.branchId,claim.record_id,1))[0]!.event;used+=BigInt(e.result.refundCents??e.result.amountCents);}
    const creditAmount=credit.amount<0n?-credit.amount:credit.amount;
    if(used+amount>creditAmount)return conflict('The supplier credit is insufficient after earlier applications.');
    return {status:'terminated',data:{schedule:pin(s),credit:credit.pin,amountCents:String(amount),effectiveDate:day,evidence:reference(d.evidence)},result:{
      identity:s.recordId,scheduleId:s.recordId,creditKey,confirmation:proposalHash([s.sha256,credit.pin,day]),effectiveDate:day,currency:'USD',refundCents:String(amount),terminationExpenseCents:String(balance-amount),
      recognizedBeforeCents:String(BigInt(s.result.principalCents)-balance),prepaidChangeCents:String(-balance),balanceCents:'0',creditRemainingCents:String(creditAmount-used-amount),
      summary:'Closed unused prepaid coverage against the supported supplier credit and identified any unrecovered expense.'}};
  }}];
