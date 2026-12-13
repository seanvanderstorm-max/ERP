import type {V} from '../../src/claims/amendment-base.js';
import type {warehouse} from './warehouse.js';
import {opPin as p} from './warehouse-job-stock.js';
type F=Awaited<ReturnType<typeof warehouse>>;
export async function movementBin(f:F,source:V,bin='Move bin'){
  const s=source.result.stock,stock=await f.seedStock(s.itemCode,{unit:s.unit,location:'Verified warehouse',bin,usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'});
  return f.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Empty verified destination.'});
}
export const carryValue=(f:F,m:V)=>f.save('carry_stock_movement_cost',{movement:p(m),evidence:'Reviewed movement '+m.id},'reviewer');
export async function putValue(f:F,receipt:V,dest:V,quantity:string){
  const physical=await f.save('put_away_receipt',{receipt:p(receipt),destination:p(dest),quantity,effectiveDate:receipt.result.effectiveDate,evidence:'Placement at '+dest.recordId});
  return {physical,valued:await carryValue(f,physical)};
}
export async function sendValue(f:F,from:V,to:V,quantity:string,day:string,reference='Transfer '+to.recordId){
  const request=await f.save('request_stock_transfer',{source:p(from),destination:p(to),quantity,effectiveDate:day,requiredDate:day,evidence:reference});
  const approved=await f.save('approve_stock_transfer',{request:p(request),quantity,effectiveDate:day,reason:'Approved warehouse shipment.'},'reviewer');
  const shipment=await f.save('dispatch_stock_transfer',{approval:p(approved),quantity,effectiveDate:day,evidence:'Driver manifest.'});
  return {shipment,valued:await carryValue(f,shipment)};
}
