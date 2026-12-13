import {conflict} from '../count-journal.js';
import {assertDispatchable} from './p8by.js';
import {pinnedOperation} from './common.js';
import {field,operation,pin,reference,table,type Definition} from './journal.js';
import {assetField,custodian,later,place,sourceEquipment,updateAsset} from './p8bp.js';
import {booking,planAccess,scheduled} from './p8bt.js';
import {jobSource} from './p8n.js';
export const actions:Definition[]=[{
  phase:'P8BV',action:'checkout_booked_equipment',title:'Check out equipment against its crew booking',actionGrants:planAccess,
  fields:[assetField(),operation('booking','Approved equipment booking',booking,'approved'),field('jobId','Scheduled job','job'),
    field('holderId','Receiving crew custodian','member'),field('location','Dispatch destination','text'),field('at','Actual checkout time with UTC offset','text'),field('evidence','Dispatch evidence','text')],
  async execute(env,d){
    const current=await sourceEquipment(env,d.equipment),asset=current.result.asset,r=await pinnedOperation(env,d.booking,booking,'approved');
    const at=later(d.at,asset.at),holderId=await custodian(env,d.holderId),location=place(d.location),evidence=reference(d.evidence);
    if(r.result.equipmentId!==current.recordId||d.jobId?.id!==r.result.jobId)return conflict('Use the equipment and job assigned to this booking.');
    const job=await jobSource(env,d.jobId);
    await assertDispatchable(env,current);
    await scheduled(env,r.result.plan);
    if(at<r.result.start||at>=r.result.end||asset.custody!=='yard')return conflict('Equipment must be ready at the yard and dispatch must fall inside the approved interval.');
    if((await env.c.query('SELECT 1 FROM '+table+" WHERE branch_id=$1 AND event->>'action'='checkout_booked_equipment' AND event#>>'{data,booking,recordId}'=$2 LIMIT 1",[env.branchId,r.recordId])).rowCount)
      return conflict('The equipment has already been dispatched for this booking.');
    return updateAsset(current,{booking:pin(r),job,holderId,location,at,evidence},
      {holderId,location,at,custody:'checked_out',checkoutRevision:current.revision+1,checkedOutAt:at,activeBooking:pin(r)},
      asset.tag+' dispatched against approved booking.',{booking:pin(r),plannedStart:r.result.start,plannedEnd:r.result.end,actualStart:at,previousHolderId:asset.holderId});
  }
}];
