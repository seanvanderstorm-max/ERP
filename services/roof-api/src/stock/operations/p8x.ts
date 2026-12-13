import type {V} from '../../claims/amendment-base.js';
import {conflict} from '../count-journal.js';
import {availability} from './availability.js';
import {decimal,scaled} from './balance.js';
import {pinnedOperation} from './common.js';
import {date,field,operation,pin,reason,reference,type Definition,type Env} from './journal.js';
import {ensureCommitmentDate,jobAccess,reserve,reservedState} from './reservations.js';
export async function cancelReservation(env:Env,r:V,day:string,note:string,evidence:string){
  const state=(await reservedState(env,r))!,a=await availability(env,r.stockId,day);await ensureCommitmentDate(env,r.stockId,day);
  if(day<r.result.effectiveDate)return conflict('The demand release predates its reservation.');
  const q=scaled(state.remaining);
  return {prior:r,status:'released',data:{reservation:pin(r),effectiveDate:day,reason:note,evidence},result:{...r.result,externalKey:undefined,externalCovered:undefined,
    authorizedQuantity:state.picked,commitmentChange:decimal(-q),releasedQuantity:decimal(q),pickedQuantity:state.picked,
    effectiveDate:day,available:decimal(scaled(a.available)+q),baseQuantity:decimal(q),summary:'Released '+decimal(q)+' unpicked '+r.result.baseUnit+' for '+r.result.jobNumber+'.'}};
}
export const actions:Definition[]=[{
  phase:'P8X',action:'cancel_job_reservation',title:'Release cancelled job demand',access:jobAccess,fields:[operation('reservation','Open reservation',reserve,'reserved'),
    field('effectiveDate','Cancellation date','date'),field('reason','Cancellation reason','textarea'),field('evidence','Job demand cancellation reference','text')],
  async execute(env,d){const r=await pinnedOperation(env,d.reservation,reserve,'reserved');return cancelReservation(env,r,date(d.effectiveDate),reason(d.reason),reference(d.evidence));}
}];
