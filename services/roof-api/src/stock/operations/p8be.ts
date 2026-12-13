import {conflict,countHistory} from '../count-journal.js';
import {id} from '../../claims/amendment-base.js';
import {field,history,operation,notFound,pin,reference,type Definition} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {approvedClass,financialRead,moneyWrite,positionForEntry,issueLayers} from './stock-value-position.js';
import {roundedRatio,stockUnits} from './stock-value-math.js';

export const actions:Definition[]=[{phase:'P8BE',action:'value_moving_average_issue',title:'Value a job issue at moving average',access:financialRead,actionGrants:moneyWrite,
  fields:[{...operation('issue','Issued stock','issue_picked_stock','issued'),referenceActions:['issue_picked_stock','replay_field_scan']},operation('classification','SKU cost class','classify_stock_sku','classified'),field('evidence','Issue valuation reference','text')],
  async execute(env,d){
    const origin=(await history(env.c,env.branchId,id(d.issue?.recordId))).at(-1)?.event;
    if(!origin)return notFound();
    if(!['issue_picked_stock','replay_field_scan'].includes(origin.operation))return conflict('Select a job issue or an accepted field issue scan.');
    const issue=await pinnedOperation(env,d.issue,origin.operation,'issued'),s=issue.result;
    const stock=(await countHistory(env.c,env.branchId,issue.stockId,1))[0]!.event;
    const cls=await approvedClass(env,d.classification,stock.data.itemCode,s.effectiveDate);
    await unused(env,'value_moving_average_issue',issue.recordId);
    const position=await positionForEntry(env,issue.stockId,s.effectiveDate),take=stockUnits(s.baseQuantity);
    if(take<=0n||position.quantity!==stockUnits(s.quantities.companyOwned)+take||position.value<0n)
      return conflict('Reconcile valued stock to the company-owned quantity immediately before this issue.');
    const cost=roundedRatio(position.value*take,position.quantity);
    return {stockId:issue.stockId,status:'costed',data:{issue:pin(issue),classification:pin(cls),evidence:reference(d.evidence)},
      result:{identity:issue.recordId,sourceQuantities:issueLayers(position.layers,take,issue),baseQuantity:s.baseQuantity,baseUnit:s.baseUnit,jobId:s.jobId,costCode:s.costCode,
        sourceQuantityBefore:String(position.quantity),sourceValueBeforeCents:String(position.value),issueCostCents:String(cost),remainingValueCents:String(position.value-cost),
        valueEffect:{stockId:issue.stockId,day:s.effectiveDate,unit:s.baseUnit,quantityChange:'-'+s.baseQuantity,amountChangeCents:String(-cost)},
        summary:'Valued '+s.baseQuantity+' '+s.baseUnit+' at the stock pool’s moving-average cost.'}};
  }}];
