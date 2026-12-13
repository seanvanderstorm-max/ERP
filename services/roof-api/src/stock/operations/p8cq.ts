import {date as calendarDate} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {lineAccess} from './stock-payable-source.js';
import {moneyReview} from './stock-value-position.js';
import {equalMonthSchedule} from './stock-value-math.js';
import {movements,prepaid,prepaidBalance} from './p8cp.js';
export const release='allocate_prepaid_period';
export function monthEnd(first:string,index:number){
  const dt=new Date(first+'T00:00:00Z');dt.setUTCDate(1);dt.setUTCMonth(dt.getUTCMonth()+index+1);dt.setUTCDate(0);return dt.toISOString().slice(0,10);
}
export function monthsCovered(first:string,last:string){
  const a=new Date(first+'T00:00:00Z'),b=new Date(last+'T00:00:00Z'),n=12*(b.getUTCFullYear()-a.getUTCFullYear())+b.getUTCMonth()-a.getUTCMonth()+1;
  if(!first.endsWith('-01')||monthEnd(first,n-1)!==last||n<1||n>1200)return conflict('Equal-month recognition requires complete calendar months within the coverage dates.');
  return n;
}
export const actions:Definition[]=[{phase:'P8CQ',action:release,title:'Recognize one prepaid coverage month',review:true,access:lineAccess,actionGrants:moneyReview,
  fields:[operation('schedule','Prepaid schedule',prepaid,'open'),{...field('policy','Recognition policy','select'),choices:['equal_calendar_months']},
    field('periodEnd','Coverage month end','date'),field('effectiveDate','Expense date','date'),field('evidence','Policy and delivery evidence','textarea')],
  async execute(env,d){
    if(d.policy!=='equal_calendar_months')return conflict('Choose the covered calendar-month policy.');
    const source=await pinnedOperation(env,d.schedule,prepaid,'open'),s=source.result,all=await movements(env,source.recordId),day=date(d.effectiveDate),period=calendarDate(d.periodEnd);
    if(all.some(e=>e.operation==='terminate_prepaid_expense'))return conflict('This prepaid schedule has been terminated.');
    const prior=all.filter(e=>e.operation===release),months=monthsCovered(s.from,s.through),index=prior.length,principal=BigInt(s.principalCents);
    if(index>=months||period!==monthEnd(s.from,index)||day<period||day<s.effectiveDate||prior.some(e=>e.result.effectiveDate>day))return conflict('Recognize the next covered month in order, on or after its end and the original accounting date.');
    const amount=equalMonthSchedule(principal,months)[index]!,before=prepaidBalance(principal,all),identity=proposalHash([source.recordId,period]);await unused(env,release,identity);
    if(amount>before)return conflict('The expense exceeds the remaining prepaid balance.');
    return {status:'recognized',data:{schedule:pin(source),policy:d.policy,periodEnd:period,effectiveDate:day,evidence:reference(d.evidence)},result:{
      identity,scheduleId:source.recordId,jobId:s.jobId,periodEnd:period,effectiveDate:day,policy:d.policy,periodNumber:index+1,periods:months,
      expenseCents:String(amount),prepaidChangeCents:String(-amount),balanceCents:String(before-amount),summary:'Recognized prepaid coverage through '+period+'.'}};
  }}];
