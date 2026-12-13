import {conflict} from '../count-journal.js';
import {field,history,operation,pin,reference,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {financialRead,moneyWrite,positionForEntry,releaseLayers} from './stock-value-position.js';
import {proportionalSlice,stockUnits} from './stock-value-math.js';

export const actions:Definition[]=[{phase:'P8BF',action:'value_unused_job_return',title:'Restore the original cost of a job return',access:financialRead,actionGrants:moneyWrite,
  fields:[operation('returned','Unused stock return','return_unused_job_stock','returned'),operation('cost','Original issue cost','value_moving_average_issue','costed'),
    field('evidence','Return valuation reference','text')],
  async execute(env,d){
    const returned=await pinnedOperation(env,d.returned,'return_unused_job_stock','returned'),issue=await pinnedOperation(env,d.cost,'value_moving_average_issue','costed'),s=returned.result;
    if(returned.stockId!==issue.stockId||returned.data.issue.recordId!==issue.data.issue.recordId||s.jobId!==issue.result.jobId)return conflict('The return must point to the same job and original issue.');
    await unused(env,'value_unused_job_return',returned.recordId);
    const position=await positionForEntry(env,issue.stockId,s.effectiveDate),take=stockUnits(s.baseQuantity);
    const original=issue.data.issue,physical=(await history(env.c,env.branchId,original.recordId,original.revision)).at(-1)?.event;
    if(!physical||physical.sha256!==original.sha256||returned.data.issue.sha256!==original.sha256)return conflict('Verify the original physical issue edition for this return.');
    const originalQuantity=stockUnits(issue.result.baseQuantity),prior=originalQuantity-stockUnits(s.remainingOnJob)-take;
    const untagged=new Map<string,bigint>(Object.entries(issue.result.sourceQuantities).map(([k,v])=>[k,-BigInt(String(v))]));
    let totalTagged=0n;
    for(const layer of physical.result.layerChanges){
      const issued=stockUnits(layer.quantity.slice(1)),remaining=(untagged.get(layer.receiptId)??0n)-issued;
      if(remaining<0n)return conflict('The valued issue cannot support the original tagged receipt quantity.');
      untagged.set(layer.receiptId,remaining);totalTagged+=issued;
    }
    const restored:Record<string,string>={};let unassigned=take;
    for(const layer of s.layerChanges){
      const quantity=stockUnits(layer.quantity);unassigned-=quantity;
      restored[layer.receiptId]=String(BigInt(restored[layer.receiptId]??'0')+quantity);
    }
    if(unassigned<0n)return conflict('The physical return allocates more than its accepted quantity.');
    // The warehouse returns tagged units first. Reserve their exact sources, even when finance values the tickets out of order.
    if(unassigned>0n){
      if(prior>totalTagged)for(const [k,n] of Object.entries(releaseLayers(untagged,prior-totalTagged)))untagged.set(k,untagged.get(k)!+BigInt(n));
      for(const [k,n] of Object.entries(releaseLayers(untagged,unassigned)))restored[k]=String(BigInt(restored[k]??'0')-BigInt(n));
    }
    const cost=proportionalSlice(BigInt(issue.result.issueCostCents),originalQuantity,prior,take);
    return {stockId:issue.stockId,status:'valued',data:{returned:pin(returned),cost:pin(issue),evidence:reference(d.evidence)},
      result:{identity:returned.recordId,sourceQuantities:restored,baseQuantity:s.baseQuantity,baseUnit:s.baseUnit,jobId:s.jobId,costCode:issue.result.costCode,
        returnCostCents:String(cost),remainingValueCents:String(position.value+cost),valueEffect:{stockId:issue.stockId,day:s.effectiveDate,unit:s.baseUnit,quantityChange:s.baseQuantity,amountChangeCents:String(cost)},
        summary:'Restored the original issue cost for '+s.baseQuantity+' '+s.baseUnit+' returned from the job.'}};
  }}];
