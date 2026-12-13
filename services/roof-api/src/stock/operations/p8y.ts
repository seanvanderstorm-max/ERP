import {conflict} from '../count-journal.js';
import {oneOf,pinnedOperation} from './common.js';
import {date,field,operation,pin,reason,type Definition} from './journal.js';
import {cancelReservation} from './p8x.js';
import {cursor,reservationReport} from './pick-report.js';
import {due,ensureCommitmentDate,jobAccess,reserve,reservedState} from './reservations.js';
const choices=['extend','release'];
export const actions:Definition[]=[{
  phase:'P8Y',action:'review_overdue_reservations',title:'Review overdue reservations',access:jobAccess,
  fields:[field('cutoff','Review cutoff','date'),field('afterId','Continue after record (optional)','cursor')],
  async execute(env,d){
    const day=date(d.cutoff),after=cursor(d.afterId),report=await reservationReport(env,day,after,100,null);
    return {status:'reviewed',data:{cutoff:day,afterId:after},result:{...report,summary:report.rows.length+' overdue reservations on this page.'}};
  }
},{
  phase:'P8Y',action:'resolve_overdue_reservation',title:'Resolve an overdue reservation',access:jobAccess,
  fields:[operation('reservation','Overdue reservation',reserve,'reserved'),{...field('decision','Resolution','select'),choices},field('effectiveDate','Review date','date'),
    field('dueDate','New due date or release date','date'),field('reason','Review reason','textarea')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.reservation,reserve,'reserved'),day=date(d.effectiveDate),decision=oneOf(d.decision,choices),note=reason(d.reason),nextDue=due(d.dueDate);
    const state=(await reservedState(env,r,day));await ensureCommitmentDate(env,r.stockId,day);
    if(!state||r.result.dueDate>=day||r.result.effectiveDate>day||state.remaining==='0')return conflict('Select an open overdue reservation with remaining demand.');
    if(decision==='release')return cancelReservation(env,r,day,note,'Overdue reservation review');
    if(nextDue<=day)return conflict('Extend the due date beyond this review date.');
    return {prior:r,status:'reserved',data:{reservation:pin(r),decision,effectiveDate:day,dueDate:nextDue,reason:note},result:{...r.result,externalKey:undefined,externalCovered:undefined,
      dueDate:nextDue,commitmentChange:'0',effectiveDate:day,summary:'Extended the reservation to '+nextDue+'.'}};
  }
}];
