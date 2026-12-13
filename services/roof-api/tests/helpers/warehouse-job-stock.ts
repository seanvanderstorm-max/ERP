import {stockReceiptFixture} from './warehouse-receipt.js';
import type {warehouse} from './warehouse.js';
import type {V} from '../../src/claims/amendment-base.js';
export const opPin=(e:V)=>({recordId:e.recordId,revision:e.revision,sha256:e.sha256});
export async function warehouseJobStock(f:Awaited<ReturnType<typeof warehouse>>,quantity='10'){
  const fixture=await stockReceiptFixture(f,quantity),day='2026-10-18',opening=opPin(fixture.opening);
  const admission=await f.save('receive_purchase_stock',{opening,receipt:fixture.receipt,quantity,effectiveDate:day,evidence:'Warehouse job intake'});
  const reserve=(n:string,ref='Job demand row 1')=>f.save('reserve_job_stock',{opening,jobId:fixture.job,quantity:n,demandReference:ref,effectiveDate:day,dueDate:'2026-10-22'});
  return {...fixture,day,admission,reserve};
}
