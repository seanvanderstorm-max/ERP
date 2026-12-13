import {bad,id,positive,type V} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {proposalHash} from '../../proposals/presentation.js';
import {getRecord} from '../../records/repository.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {positiveAmount} from './balance.js';
import {unused} from './common.js';
import {allocation,receiptField,receiptGrants,receiptLine} from './intake.js';
import {date,field,notFound,reference,type Definition,type Env} from './journal.js';
export async function jobSource(env:Env,value:V){
  exact(value,['id','revision']);
  const record=await getRecord(env.c,env.ctx,'jobs',id(value.id)) as V;
  if(record.branchId!==env.branchId)return notFound();
  if(!positive(value.revision)||value.revision!==record.revision||record.state==='archived')return conflict('Choose the current active job edition.');
  return {id:record.id,revision:record.revision,number:record.number};
}
const action='route_direct_to_job';
export const actions:Definition[]=[{
  phase:'P8N',action,title:'Route a receipt directly to a job',actionGrants:receiptGrants,fields:[receiptField,field('jobId','Receiving job','job'),field('quantity','Direct-delivery quantity','decimal'),
    field('effectiveDate','Job delivery date','date'),field('evidence','Direct-delivery policy and proof','text')],
  async execute(env,d){
    const r=await receiptLine(env,d.receipt),job=await jobSource(env,d.jobId),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    if(day<r.snapshot.data.deliveredOn||r.snapshot.jobId!==job.id)return conflict('Choose the receipt’s authorized job and actual delivery date.');
    const identity=proposalHash([r.receipt.recordId,r.receipt.lineKey,stockTextKey(evidence)]);await unused(env,action,identity);
    const remaining=await allocation(env,r,'good',q);
    return {status:'routed',data:{receipt:r.receipt,jobId:{id:job.id,revision:job.revision},quantity:q,effectiveDate:day,evidence},result:{identity,receiptId:r.receipt.recordId,lineKey:r.receipt.lineKey,
      jobId:job.id,jobNumber:job.number,baseQuantity:q,baseUnit:r.line.unit,warehouseQuantity:'0',sourceQuantity:q,intakeCondition:'good',remainingSourceQuantity:remaining,effectiveDate:day,
      summary:'Delivered '+q+' '+r.line.unit+' directly to job '+job.number+'.'}};
  }
}];
