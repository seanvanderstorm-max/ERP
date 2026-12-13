import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
import {dispatch,transferHistory} from './transfers.js';
import {dispatchLayers} from './transit-layers.js';
export const actions:Definition[]=[{
  phase:'P8AH',action:dispatch,title:'Dispatch part of an approved stock transfer',fields:[operation('approval','Transfer approval','approve_stock_transfer','approved'),
    field('quantity','Dispatched quantity','decimal'),field('effectiveDate','Dispatch date','date'),field('evidence','Shipping manifest','text')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.approval,'approve_stock_transfer','approved'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    const events=await transferHistory(env,a.result.transferId),sent=events.filter(e=>e.action===dispatch&&e.data.approval.recordId===a.recordId).reduce((n,e)=>n+scaled(e.result.baseQuantity),0n);
    const remaining=scaled(a.result.baseQuantity)-sent-scaled(q);
    if(day<a.result.effectiveDate||remaining<0n)return conflict('Dispatch exceeds the remaining transfer approval or precedes it.');
    const identity=proposalHash([a.recordId,stockTextKey(evidence)]);await unused(env,dispatch,identity);
    const requested=events.find(e=>e.recordId===a.result.transferId)!;
    const applied=await effect(env,a.stockId,day,'delta',change({usable:'-'+q})),layers=await dispatchLayers(env,a.stockId,requested.result.source.itemCode,a.result.baseUnit,day,q);
    return {stockId:a.stockId,status:'dispatched',data:{approval:pin(a),quantity:q,effectiveDate:day,evidence},result:{...applied,...layers,identity,transferId:a.result.transferId,
      sourceStockId:a.stockId,destinationStockId:a.result.destinationStockId,baseQuantity:q,baseUnit:a.result.baseUnit,effectiveDate:day,commitmentChange:'-'+q,
      transitChange:q,remainingToDispatch:decimal(remaining),summary:'Dispatched '+q+' '+a.result.baseUnit+'. '+decimal(remaining)+' approved units remain.'}};
  }
}];
