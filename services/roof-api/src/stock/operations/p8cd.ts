import {id,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation} from './common.js';
import {date,field,history,notFound,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {related} from './p8bt.js';
import {accrued,previousDate,rental,rentalAccess} from './p8cb.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {moneyReview} from './stock-value-position.js';

export const rentalCharge='reconcile_equipment_rental_charge',expenseCharge='allocate_equipment_expense';
export const externalAccess=[...new Set([...rentalAccess,...lineAccess,'jobs:read'])];
export const billIdentity=(v:V)=>proposalHash([v.recordId,v.allocationId,v.lineKey]);
export async function usedBill(env:Env,p:V){
  const {rows}=await env.c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND revision=1 AND event#>>'{data,billLine,recordId}'=$2 AND event#>>'{data,billLine,allocationId}'=$3 AND event#>>'{data,billLine,lineKey}'=$4",
    [env.branchId,p.recordId,p.allocationId,p.lineKey]);
  const events:V[]=[];
  for(const r of rows)events.push((await history(env.c,env.branchId,r.record_id)).at(-1)!.event);
  return events;
}
export const actions:Definition[]=[{
  phase:'P8CD',action:rentalCharge,title:'Reconcile an equipment rental charge',review:true,access:externalAccess,actionGrants:moneyReview,
  fields:[{...operation('rental','Equipment rental agreement',rental,'on_hire'),referenceStatuses:['on_hire','off_hire_requested','off_hire_confirmed']},
    field('billLine','Accepted supplier bill line','payable-bill'),field('from','First invoiced day','date'),field('through','Last invoiced day','date'),field('evidence','Invoice reconciliation evidence','text')],
  async execute(env,d){
    const current=(await history(env.c,env.branchId,id(d.rental?.recordId))).at(-1)?.event;
    if(!current)return notFound();
    const r=await pinnedOperation(env,d.rental,rental,current.status),bill=await payableLine(env,d.billLine,'bill','equipment'),from=date(d.from),through=date(d.through);
    if(bill.vendorId!==r.result.supplier.id||bill.amount<=0n||from<r.result.onHire||through<from||through>bill.date||r.result.offHireOn&&through>r.result.offHireOn)
      return conflict('Match the rental supplier and billable dates on the accepted invoice.');
    if((await usedBill(env,bill.pin)).length)return conflict('This supplier bill line already supports a financial record.');
    const prior=await related(env,rentalCharge,r.result.equipmentId);
    if(prior.some(e=>e.result.rentalId===r.recordId&&e.result.from<=through&&from<=e.result.through))
      return conflict('A previous invoice already covers part of this rental interval.');
    const expected=accrued(r.result,through)-accrued(r.result,previousDate(from)),difference=bill.amount-expected;
    return {status:difference===0n?'matched':'variance_identified',data:{rental:pin(r),billLine:bill.pin,from,through,evidence:reference(d.evidence)},
      result:{equipmentId:r.result.equipmentId,rentalId:r.recordId,supplierId:bill.vendorId,jobId:bill.jobId,effectiveDate:bill.date,from,through,billKey:billIdentity(bill.pin),
        expectedCents:String(expected),actualCents:String(bill.amount),varianceCents:String(difference),externalCents:String(bill.amount),internalCents:'0',nativeAPAlreadyRecorded:true,
        summary:bill.reference+' compared with the accepted rental terms.'}};
  }
}];
