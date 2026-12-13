import {conflict} from '../count-journal.js';
import {assertEquipmentBookingReady} from './p8by.js';
import {pinnedOperation} from './common.js';
import {field,history,operation,pin,reason,type Definition} from './journal.js';
import {booking,bookings,planAccess,scheduled} from './p8bt.js';
export const actions:Definition[]=[{
  phase:'P8BU',action:'approve_equipment_booking',title:'Approve an equipment booking',access:planAccess,review:true,
  fields:[operation('booking','Requested booking',booking,'requested'),field('reason','Booking review','textarea')],
  async execute(env,d){
    const b=await pinnedOperation(env,d.booking,booking,'requested'),r=b.result;
    if(b.actor===env.ctx.subject)return conflict('A different person must approve this booking.');
    await scheduled(env,r.plan);
    const asset=(await history(env.c,env.branchId,r.equipmentId)).at(-1)!.event.result.asset;
    await assertEquipmentBookingReady(env,r.equipmentId);
    if(['lost','missing'].includes(asset.custody))return conflict('The equipment is unavailable for this booking.');
    const collision=(await bookings(env,r.equipmentId,r.start,r.end)).find(e=>e.status==='approved');
    if(collision)return conflict('Equipment booking conflicts with approved booking '+collision.recordId+' from '+collision.result.start+' through '+collision.result.end+'.');
    return {prior:b,status:'approved',data:{booking:pin(b),reason:reason(d.reason)},result:{...r,summary:asset.tag+' approved '+r.start+' through '+r.end+'.'}};
  }
},{
  phase:'P8BU',action:'cancel_equipment_booking',title:'Cancel an approved equipment booking',access:planAccess,review:true,
  fields:[operation('booking','Approved booking',booking,'approved'),field('reason','Cancellation reason','textarea')],
  async execute(env,d){
    const b=await pinnedOperation(env,d.booking,booking,'approved');
    const used=await env.c.query("SELECT 1 FROM roof_ops.inventory_operation_event WHERE branch_id=$1 AND event->>'action'='checkout_booked_equipment' AND event#>>'{data,booking,recordId}'=$2 LIMIT 1",
      [env.branchId,b.recordId]);
    if(used.rowCount)return conflict('This approved booking already has a physical checkout.');
    return {prior:b,status:'cancelled',data:{booking:pin(b),reason:reason(d.reason)},result:{...b.result,summary:'Equipment booking cancelled.'}};
  }
}];
