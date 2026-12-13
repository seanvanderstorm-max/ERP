import {date as calendarDate} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {field,history,pin,reference,table,type Definition,type Env} from './journal.js';
import {unused} from './common.js';
import {billIdentity,usedBill} from './p8cd.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {moneyReview} from './stock-value-position.js';
import {cents} from './stock-value-math.js';

export const prepaid='declare_prepaid_expense';
export async function movements(env:Env,scheduleId:string,cutoff?:string){
  const query=await env.c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND revision=1 AND event#>>'{result,scheduleId}'=$2 AND ($3::text IS NULL OR event#>>'{result,effectiveDate}'<=$3) ORDER BY entry_sequence",[env.branchId,scheduleId,cutoff??null]);
  const result=[];
  for(const r of query.rows)result.push((await history(env.c,env.branchId,r.record_id)).at(-1)!.event);
  return result;
}
export function prepaidBalance(principal:bigint,events:Awaited<ReturnType<typeof movements>>){
  return events.reduce((n,e)=>n+BigInt(e.result.prepaidChangeCents??'0'),principal);
}
export const actions:Definition[]=[{phase:'P8CP',action:prepaid,title:'Record a prepaid supplier expense',review:true,access:lineAccess,actionGrants:moneyReview,
  fields:[field('billLine','Prepaid supplier bill line','payable-bill'),field('service','Covered service','text'),field('from','Coverage starts','date'),field('through','Coverage ends','date'),
    field('principalCents','Deferred cost (USD)','money'),field('evidence','Coverage agreement and amount evidence','textarea')],
  async execute(env,d){
    const bill=await payableLine(env,d.billLine,'bill','prepaid'),service=reference(d.service),from=calendarDate(d.from),through=calendarDate(d.through),principal=cents(d.principalCents);
    if(through<from||through<bill.date)return conflict('The coverage must extend through or beyond the supplier accounting date.');
    const billKey=billIdentity(bill.pin),identity=proposalHash([billKey,stockTextKey(service),from,through]);await unused(env,prepaid,identity);
    const prior=await usedBill(env,bill.pin);
    if(prior.some(e=>e.operation!==prepaid))return conflict('The source supplier line is already assigned to another cost treatment.');
    const remaining=bill.amount-prior.reduce((sum,e)=>sum+BigInt(e.result.principalCents),0n);
    if(principal<=0n||principal>remaining)return conflict('Choose a positive deferred amount within the unused bill balance.');
    return {status:'open',data:{billLine:bill.pin,service,from,through,principalCents:String(principal),evidence:reference(d.evidence)},
      result:{identity,billKey,jobId:bill.jobId,vendorId:bill.vendorId,effectiveDate:bill.date,currency:'USD',service,from,through,principalCents:String(principal),balanceCents:String(principal),
        billRemainingCents:String(remaining-principal),summary:'Opened prepaid coverage for '+service+' from '+from+' through '+through+'.'}};
  }}];
