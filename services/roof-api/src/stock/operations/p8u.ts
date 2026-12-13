import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {change,decimal,effect,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
import {receiptLayer} from './layers.js';
const action='return_supplier_stock';
export const actions:Definition[]=[{
  phase:'P8U',action,title:'Return unconsumed stock to its supplier',fields:[operation('receipt','Original stock admission','receive_purchase_stock','received'),
    operation('opening','Returning bin','establish_opening_stock','opened'),field('quantity','Quantity returned','decimal'),field('effectiveDate','Return date','date'),
    field('evidence','Supplier return reference','text')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.receipt,'receive_purchase_stock','received'),o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),
      q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    const available=await availability(env,o.stockId,day),layer=await receiptLayer(env,r,o.stockId,day);
    if(scaled(q)>scaled(layer)||scaled(q)>scaled(available.available))return conflict('The requested return exceeds this unconsumed receipt or uncommitted stock in the selected bin.');
    const identity=proposalHash([r.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
    const applied=await effect(env,o.stockId,day,'delta',change({usable:'-'+q}));
    return {stockId:o.stockId,status:'returned',data:{receipt:pin(r),opening:pin(o),quantity:q,effectiveDate:day,evidence},result:{...applied,identity,vendorId:r.result.vendorId,
      layerChanges:[{receiptId:r.recordId,stockId:o.stockId,quantity:'-'+q}],remainingReceiptQuantity:decimal(scaled(layer)-scaled(q)),baseQuantity:q,baseUnit:r.result.baseUnit,effectiveDate:day,
      summary:'Returned '+q+' '+r.result.baseUnit+' to the supplier under '+evidence+'.'}};
  }
}];
