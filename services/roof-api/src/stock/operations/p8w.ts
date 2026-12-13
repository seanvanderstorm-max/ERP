import {conflict} from '../count-journal.js';
import {availability} from './availability.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation} from './common.js';
import {date,field,operation,pin,reason,type Definition} from './journal.js';
import {ensureCommitmentDate,jobAccess,reserve,reservedState} from './reservations.js';
export const actions:Definition[]=[{
  phase:'P8W',action:'amend_job_reservation',title:'Change the reserved job quantity',access:jobAccess,
  fields:[operation('reservation','Open reservation',reserve,'reserved'),field('quantity','New total reservation','decimal'),field('effectiveDate','Amendment date','date'),field('reason','Change reason','textarea')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.reservation,reserve,'reserved'),state=(await reservedState(env,r))!,q=positiveAmount(d.quantity),day=date(d.effectiveDate);
    await ensureCommitmentDate(env,r.stockId,day);
    const difference=scaled(q)-scaled(r.result.authorizedQuantity),a=await availability(env,r.stockId,day);
    if(day<r.result.effectiveDate||scaled(q)<scaled(state.picked)||difference===0n||difference>scaled(a.available))return conflict('The amendment must protect picked stock and fit the available balance.');
    return {prior:r,status:'reserved',data:{reservation:pin(r),quantity:q,effectiveDate:day,reason:reason(d.reason)},result:{...r.result,identity:undefined,externalKey:undefined,externalCovered:undefined,
      previousQuantity:r.result.authorizedQuantity,authorizedQuantity:q,commitmentChange:decimal(difference),available:decimal(scaled(a.available)-difference),baseQuantity:q,effectiveDate:day,
      summary:'Changed the reservation from '+r.result.authorizedQuantity+' to '+q+' '+r.result.baseUnit+'.'}};
  }
}];
