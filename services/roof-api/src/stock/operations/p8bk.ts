import {id} from '../../claims/amendment-base.js';
import {getRecord} from '../../records/repository.js';
import {conflict} from '../count-journal.js';
import {field,history,notFound,pin,reference,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {financialRead,moneyReview} from './stock-value-position.js';
const issue='value_moving_average_issue',returned='value_unused_job_return';
export const actions:Definition[]=[{phase:'P8BK',action:'handoff_inventory_job_cost',title:'Deliver inventory cost to the job',review:true,
  access:[...financialRead,'jobs:read','cost:read'],actionGrants:[...moneyReview,'cost:write'],
  fields:[{...field('source','Issue or return valuation','operation'),referenceActions:[issue,returned]},field('evidence','Job-cost handoff evidence','textarea')],
  async execute(env,d){
    const origin=(await history(env.c,env.branchId,id(d.source?.recordId))).at(-1)?.event;
    if(!origin)return notFound();
    if(![issue,returned].includes(origin.operation))return conflict('Choose a valued stock issue or a valued job return.');
    const isIssue=origin.operation===issue,cost=await pinnedOperation(env,d.source,origin.operation,isIssue?'costed':'valued');
    const job=await getRecord(env.c,env.ctx,'jobs',cost.result.jobId);
    if(job.branchId!==env.branchId||job.state==='archived')return conflict('The issuing job must be active in this branch.');
    await unused(env,'handoff_inventory_job_cost',cost.recordId);
    const receiptRefs=[];
    for(const sourceId of Object.keys(cost.result.sourceQuantities)){
      const layer=(await history(env.c,env.branchId,sourceId,1))[0]?.event;
      if(layer?.data.receipt?.lineKey)receiptRefs.push({admission:pin(layer),receipt:layer.data.receipt,lineKey:layer.data.receipt.lineKey});
    }
    const amount=isIssue?BigInt(cost.result.issueCostCents):-BigInt(cost.result.returnCostCents);
    return {stockId:cost.stockId,status:'delivered',data:{source:pin(cost),evidence:reference(d.evidence)},result:{
      identity:cost.recordId,jobId:job.id,jobNumber:job.number,costCode:cost.result.costCode,quantity:cost.result.baseQuantity,unit:cost.result.baseUnit,
      effectiveDate:cost.result.valueEffect.day,amountCents:String(amount),kind:isIssue?'issue':'return',receiptRefs,
      summary:'Delivered the reviewed stock cost to '+job.number+' / '+cost.result.costCode+'.'}};
  }}];
