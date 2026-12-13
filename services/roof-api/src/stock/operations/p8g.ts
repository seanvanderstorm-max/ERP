import {conflict} from '../count-journal.js';
import {asAmounts,effect,position} from './balance.js';
import {unused} from './common.js';
import {field,pin,reason,source,stockFields,type Definition} from './journal.js';
const action='establish_opening_stock';
export const actions:Definition[]=[{
  phase:'P8G',action,title:'Establish an opening stock balance',fields:[...stockFields,field('reason','Opening evidence','textarea')],
  async execute(env,d){
    const e=await source(env,d),balance=await position(env,e.stockId);await unused(env,action,e.stockId);
    if(balance.last&&balance.last.action!=='approve_quantity_adjustment')return conflict('An opening or movement is already present for this stock.');
    if(balance.last&&e.data.countDate>balance.date!)return conflict('Reconcile the newer count with the authorized adjustment before opening stock.');
    const day=balance.date??e.data.countDate,applied=await effect(env,e.stockId,day,'set',asAmounts(balance.quantities??e.quantities));
    const {itemCode,itemName,unit,location,bin}=e.data;
    return {stockId:e.stockId,status:'opened',data:{stockId:e.stockId,sourceRevision:e.revision,sourceSha256:e.sha256,reason:reason(d.reason)},result:{
      ...applied,identity:e.stockId,stock:{itemCode,itemName,unit,location,bin},effectiveDate:day,baseQuantity:applied.quantities.physical,baseUnit:unit,
      sourceRevision:e.revision,sourceSha256:e.sha256,sourceQuantities:e.quantities,priorAdjustment:balance.last?pin(balance.last):null,
      summary:'Opening balance of '+applied.quantities.physical+' '+unit+' at '+location+'.'}};
  }
}];
