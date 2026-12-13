import type {warehouse} from './warehouse.js';
import {opPin as p} from './warehouse-job-stock.js';
import {valuedWarehouse} from './warehouse-value-flow.js';
export async function stockControlFixture(f:Awaited<ReturnType<typeof warehouse>>){
  const s=await valuedWarehouse(f,'0','10',0n,'10000');
  const returned=await f.save('return_supplier_stock',{receipt:p(s.received),opening:p(s.opening),quantity:'2',effectiveDate:s.day,evidence:'Returned two unconsumed units'});
  const adjustment=await f.save('value_supplier_stock_return',{receipt:p(s.provisional),returned:p(returned)},'reviewer');
  const control=await f.save('observe_stock_gl_control',{cutoff:s.day,account:'1200 Inventory',amountCents:'80500',reference:'Fort Worth closing control',scope:'Fort Worth branch company-owned materials, USD.'});
  const data={control:p(control),review:'Compared the warehouse with the independently supplied control.'};
  return {...s,returned,adjustment,control,data};
}
