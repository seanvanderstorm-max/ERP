import {stockReceiptFixture} from './warehouse-receipt.js';
import {opPin as p} from './warehouse-job-stock.js';
import type {warehouse} from './warehouse.js';

export async function valuedWarehouse(f:Awaited<ReturnType<typeof warehouse>>,openingQuantity='10',receiptQuantity='10',openingRate=1000n,receiptRate='1400'){
  const source=await stockReceiptFixture(f),day='2026-10-18';
  const stock=await f.seedStock('roof',{unit:'squares',bin:'COST',usable:openingQuantity,damaged:'0',quarantined:'0',thirdParty:'0'});
  const sp={stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256};
  const opening=await f.save('establish_opening_stock',{...sp,reason:'Verified opening inventory.'});
  const proposed=await f.save('propose_stock_cost_policy',{itemClass:'Roof stock',method:'moving_average',effectiveDate:'2026-01-01',evidence:'Written stock policy'});
  const approved=await f.save('approve_stock_cost_policy',{proposal:p(proposed),review:'Independent cost policy review.'},'reviewer');
  const classification=await f.save('classify_stock_sku',{...sp,policy:p(approved),effectiveDate:'2026-01-02',evidence:'Verified item class.'});
  const openingValue=await f.save('value_opening_stock',{opening:p(opening),classification:p(classification),supportedQuantity:openingQuantity,
    amountCents:String(BigInt(openingQuantity)*openingRate),evidence:'Opening inventory control'},'reviewer');
  async function admit(quantity:string,unitCostCents:string,reference:string){
    const received=await f.save('receive_purchase_stock',{opening:p(opening),receipt:source.receipt,quantity,effectiveDate:day,evidence:reference});
    const provisional=await f.save('value_provisional_receipt',{receipt:p(received),classification:p(classification),unitCostCents,evidence:reference});
    return {received,provisional};
  }
  const {received,provisional}=await admit(receiptQuantity,receiptRate,'Initial material admission');
  async function issue(quantity:string,reference='Crew issue'){
    const reservation=await f.save('reserve_job_stock',{opening:p(opening),jobId:source.job,quantity,demandReference:reference,effectiveDate:day,dueDate:day});
    const picked=await f.save('pick_reserved_stock',{reservation:p(reservation),quantity,effectiveDate:day,evidence:reference});
    const issued=await f.save('issue_picked_stock',{pick:p(picked),quantity,costCode:'roof',effectiveDate:day,evidence:reference});
    const data={issue:p(issued),classification:p(classification),evidence:reference};
    const cost=await f.save('value_moving_average_issue',data);
    return {issued,cost,data};
  }
  return {stock,opening,classification,openingValue,received,provisional,admit,issue,source,day};
}
