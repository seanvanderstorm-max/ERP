import {conflict} from '../count-journal.js';
import {availability} from './availability.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation} from './common.js';
import {date,field,operation,pin,reason,type Definition} from './journal.js';
import {ensureCommitmentDate} from './reservations.js';
import {transfer,transferHistory} from './transfers.js';
const action='approve_stock_transfer';
export const actions:Definition[]=[{
  phase:'P8AG',action,title:'Approve stock for transfer dispatch',review:true,
  fields:[operation('request','Transfer request',transfer,'requested'),field('quantity','Approved quantity','decimal'),field('effectiveDate','Approval date','date'),field('reason','Approval reason','textarea')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.request,transfer,'requested'),q=positiveAmount(d.quantity),day=date(d.effectiveDate);
    if(r.actor===env.ctx.subject||day<r.result.effectiveDate)return conflict('Independent approval is required on or after the request date.');
    await ensureCommitmentDate(env,r.stockId,day);
    const a=await availability(env,r.stockId,day),events=await transferHistory(env,r.recordId);
    const approved=events.filter(e=>e.action===action).reduce((n,e)=>n+scaled(e.result.baseQuantity),0n),remaining=scaled(r.result.requestedQuantity)-approved-scaled(q);
    if(remaining<0n||scaled(q)>scaled(a.available))return conflict('This transfer approval exceeds the open request or available usable stock.');
    return {stockId:r.stockId,status:'approved',data:{request:pin(r),quantity:q,effectiveDate:day,reason:reason(d.reason)},result:{transferId:r.recordId,sourceStockId:r.stockId,
      destinationStockId:r.result.destinationStockId,baseQuantity:q,baseUnit:r.result.baseUnit,effectiveDate:day,commitmentChange:q,unapprovedQuantity:decimal(remaining),
      available:decimal(scaled(a.available)-scaled(q)),summary:'Approved '+q+' '+r.result.baseUnit+' to ship.'}};
  }
}];
