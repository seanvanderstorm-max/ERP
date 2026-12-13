import type {V} from '../../claims/amendment-base.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation} from './common.js';
import {date,field,history,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {accrued,rental,rentalAccess} from './p8cb.js';
import {moneyReview,moneyWrite} from './stock-value-position.js';
export function exposure(r:V,cutoff:string){
  const end=r.offHireOn&&r.offHireOn<cutoff?r.offHireOn:cutoff,actual=accrued(r,end),scheduled=accrued(r,r.expectedOffHire),excess=actual>scheduled?actual-scheduled:0n;
  return {through:end,accruedCents:String(actual),overdueCents:String(excess),offHireConfirmed:!!r.offHireOn&&r.offHireOn<=cutoff,
    requestReference:r.requestReference??null,confirmation:r.confirmation??null};
}
export async function rentalPage(env:Env,cutoff:string,after:string|null,limit:number){
  const ids=(await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{result,onHire}'<=$3 AND ($4::uuid IS NULL OR record_id>$4) ORDER BY record_id LIMIT $5",[env.branchId,rental,cutoff,after,limit+1])).rows;
  const items=[];
  for(const row of ids.slice(0,limit)){
    const trail=await history(env.c,env.branchId,row.record_id);
    const selected=trail.map(x=>x.event).filter(e=>(e.result.confirmedOn??e.result.requestOn??e.result.onHire)<=cutoff).at(-1)!;
    items.push({rental:pin(selected),equipmentId:selected.result.equipmentId,tag:selected.result.tag,supplier:selected.result.supplier.name,
      expectedOffHire:selected.result.expectedOffHire,status:selected.status,...exposure(selected.result,cutoff)});
  }
  return {cutoff,currency:'USD',items,nextAfterId:ids.length>limit?items.at(-1)!.rental.recordId:null};
}
export const actions:Definition[]=[{
  phase:'P8CC',action:'request_equipment_off_hire',title:'Record an equipment off-hire request',access:rentalAccess,actionGrants:moneyWrite,
  fields:[operation('rental','Active rental',rental,'on_hire'),field('day','Request date','date'),field('evidence','Request reference','text')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.rental,rental,'on_hire'),requestOn=date(d.day),requestReference=reference(d.evidence);
    if(requestOn<r.result.onHire)return conflict('The off-hire request cannot predate the rental.');
    return {prior:r,status:'off_hire_requested',data:{rental:pin(r),day:requestOn,evidence:requestReference},
      result:{...r.result,requestOn,requestReference,summary:'Off-hire requested; awaiting supplier confirmation.'}};
  }
},{
  phase:'P8CC',action:'confirm_equipment_off_hire',title:'Confirm supplier off-hire',access:rentalAccess,actionGrants:moneyReview,review:true,
  fields:[operation('rental','Requested off-hire',rental,'off_hire_requested'),field('lastBillableDay','Supplier-confirmed last billable day','date'),
    field('confirmedOn','Supplier confirmation date','date'),field('evidence','Supplier off-hire confirmation','text')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.rental,rental,'off_hire_requested'),offHireOn=date(d.lastBillableDay),confirmedOn=date(d.confirmedOn);
    if(r.actor===env.ctx.subject||offHireOn<r.result.onHire||confirmedOn<offHireOn||confirmedOn<r.result.requestOn)
      return conflict('Independently verify the agreement dates and supplier confirmation.');
    const confirmation=reference(d.evidence);
    return {prior:r,status:'off_hire_confirmed',data:{rental:pin(r),lastBillableDay:offHireOn,confirmedOn,evidence:confirmation},
      result:{...r.result,offHireOn,confirmedOn,confirmation,finalContractCents:String(accrued(r.result,offHireOn)),summary:'Supplier confirmed the last billable day '+offHireOn+'.'}};
  }
}];
