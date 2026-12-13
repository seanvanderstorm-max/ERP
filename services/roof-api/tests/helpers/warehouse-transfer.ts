import type {warehouse} from './warehouse.js';
import {opPin} from './warehouse-job-stock.js';
export async function transferFixture(f:Awaited<ReturnType<typeof warehouse>>,quantity='6',destinationUsable='0'){
  const from=await f.seedStock('SHINGLE',{location:'Main warehouse',usable:'10',damaged:'0',quarantined:'0',thirdParty:'0'}),
    to=await f.seedStock('SHINGLE',{location:'Crew truck',usable:destinationUsable,damaged:'0',quarantined:'0',thirdParty:'0'});
  const open=(e:typeof from)=>f.save('establish_opening_stock',{stockId:e.stockId,sourceRevision:e.revision,sourceSha256:e.sha256,reason:'Starting count.'});
  const origin=await open(from),dest=await open(to),day='2026-01-15';
  const request=await f.save('request_stock_transfer',{source:opPin(origin),destination:opPin(dest),quantity,effectiveDate:day,requiredDate:'2026-01-21',evidence:'Transfer TX-1'});
  const approve=(q=quantity)=>f.save('approve_stock_transfer',{request:opPin(request),quantity:q,effectiveDate:day,reason:'Ship available units.'},'reviewer');
  const ship=(approval:typeof from,q:string,evidence='Carrier manifest')=>f.save('dispatch_stock_transfer',{approval:opPin(approval),quantity:q,effectiveDate:day,evidence});
  return {from,to,origin,dest,day,request,approve,ship};
}
