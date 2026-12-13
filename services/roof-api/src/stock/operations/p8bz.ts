import {bad} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation,unused} from './common.js';
import {field,operation,pin,reason,reference,type Definition} from './journal.js';
import {custodian,instant,normal} from './p8bp.js';
import {related} from './p8bt.js';
import {defect} from './p8by.js';
export const repair='open_equipment_repair',repairAccess=['cost:read'];
const cents=(v:unknown)=>typeof v==='string'&&/^(0|[1-9]\d{0,13})$/.test(v)?v:bad('Enter documented nonnegative US dollar costs in cents.');
export const actions:Definition[]=[{
  phase:'P8BZ',action:repair,title:'Open an equipment repair order',access:repairAccess,actionGrants:['cost:write'],
  fields:[operation('defect','Open equipment defect',defect,'active'),field('order','Repair order number','text'),field('technicianId','Responsible technician','member'),
    field('at','Work order start with UTC offset','text'),field('scope','Repair scope','textarea')],
  async execute(env,d){
    const block=await pinnedOperation(env,d.defect,defect,'active'),at=instant(d.at),order=reference(d.order),scope=reason(d.scope);
    if(at<block.result.reportedAt)return conflict('The repair order cannot predate its defect report.');
    const identity=proposalHash(normal(order));await unused(env,repair,identity);
    if((await related(env,repair,block.result.equipmentId)).some(r=>r.status==='open'&&r.result.defect.recordId===block.recordId))return conflict('This defect already has an open repair order.');
    const technicianId=await custodian(env,d.technicianId);
    return {status:'open',data:{defect:pin(block),order,technicianId,at,scope},result:{identity,equipmentId:block.result.equipmentId,defect:pin(block),
      order,technicianId,openedAt:at,summary:'Repair '+order+' · '+block.result.tag}};
  }
},{
  phase:'P8BZ',action:'complete_equipment_repair',title:'Complete an equipment repair order',access:repairAccess,actionGrants:['cost:write'],
  fields:[operation('order','Open repair order',repair,'open'),field('at','Completion time with UTC offset','text'),field('partsCents','Documented parts cost','money'),
    field('laborCents','Documented labor cost','money'),field('evidence','Repair ticket or invoice','text'),field('work','Work completed','textarea')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.order,repair,'open'),at=instant(d.at);
    if(at<r.result.openedAt)return conflict('Completion cannot predate the repair order.');
    const partsCents=cents(d.partsCents),laborCents=cents(d.laborCents),evidence=reference(d.evidence),work=reason(d.work);
    return {prior:r,status:'completed',data:{order:pin(r),at,partsCents,laborCents,evidence,work},
      result:{...r.result,completedAt:at,partsCents,laborCents,totalCents:(BigInt(partsCents)+BigInt(laborCents)).toString(),
        evidence,summary:'Completed repair '+r.result.order+'.'}};
  }
}];
