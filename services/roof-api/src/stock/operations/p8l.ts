import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {change,effect,positiveAmount} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {allocation,convertReceipt,receiptField,receiptGrants,receiptLine} from './intake.js';
import {date,field,operation,pin,reference,type Definition,type Env} from './journal.js';
import type {V} from '../../claims/amendment-base.js';
export function receiveAction(phase:string,action:string,title:string,kind:'good'|'damaged'):Definition{
  return {phase,action,title,actionGrants:receiptGrants,fields:[operation('opening','Destination stock','establish_opening_stock','opened'),receiptField,
    field('quantity','Quantity to receive','decimal'),field('effectiveDate','Stock receipt date','date'),field('evidence','Stock admission reference','text')],
    async execute(env:Env,d:V){
      const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),r=await receiptLine(env,d.receipt),q=positiveAmount(d.quantity),day=date(d.effectiveDate);
      if(day<r.snapshot.data.deliveredOn)return conflict('Choose a stock receipt date on or after the physical delivery.');
      const evidence=reference(d.evidence),identity=proposalHash([r.receipt.recordId,r.receipt.lineKey,kind,stockTextKey(evidence)]);await unused(env,action,identity);
      const remaining=await allocation(env,r,kind,q),converted=await convertReceipt(env,o.result.stock,r.line,q);
      const bucket=kind==='good'?'usable':'damaged',applied=await effect(env,o.stockId,day,'delta',change({[bucket]:converted.baseQuantity}));
      return {stockId:o.stockId,status:'received',data:{opening:pin(o),receipt:r.receipt,quantity:q,effectiveDate:day,evidence},result:{...applied,...converted,identity,stock:o.result.stock,
        receiptId:r.receipt.recordId,lineKey:r.receipt.lineKey,sourceQuantity:q,sourceUnit:r.line.unit,intakeCondition:kind,remainingSourceQuantity:remaining,
        effectiveDate:day,baseUnit:o.result.baseUnit,jobId:r.snapshot.jobId,vendorId:r.snapshot.sourceSnapshot.purchaseSnapshot.vendorId,
        summary:'Admitted '+converted.baseQuantity+' '+o.result.baseUnit+' as '+bucket+' from '+r.snapshot.data.packingSlipRef+'.'}};
    }};
}
export const actions:Definition[]=[receiveAction('P8L','receive_purchase_stock','Admit a purchase receipt to stock','good')];
