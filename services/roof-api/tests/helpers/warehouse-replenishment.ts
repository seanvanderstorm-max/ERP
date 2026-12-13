import {opPin} from './warehouse-job-stock.js';
import {transferFixture} from './warehouse-transfer.js';
import type {warehouse} from './warehouse.js';
export async function warehouseReplenishment(f:Awaited<ReturnType<typeof warehouse>>){
  const s=await transferFixture(f,'3','7'),a=await s.approve(),shipment=await s.ship(a,'3');
  const proposed=await f.save('propose_stocking_levels',{opening:opPin(s.dest),minimum:'10',maximum:'20',effectiveDate:s.day,evidence:'Approved yard targets'});
  const policy=await f.save('approve_stocking_levels',{proposal:opPin(proposed),reason:'Checked usage and space.'},'reviewer');
  const data={policy:opPin(policy),cutoff:s.day,through:'2026-01-25'};
  return {...s,shipment,policy,data};
}
