import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehouseReplenishment} from '../../dist/tests/helpers/warehouse-replenishment.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseReplenishment(source),view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const request={...s.data,policy:s.policy};
    const first=await submitOperation(view,'suggest_stock_replenishment',request);
    await checkOperationResult(view,first,{available:'7',confirmedInbound:'3',uncoveredDemand:'0',maximum:'20',requiredQuantity:'10'},[first.result.summary]);
    assert.deepEqual(first.result.inboundSources[0].shipment,operationPin(s.shipment));
    await submitOperation(view,'refuse_stock_transfer',{shipment:s.shipment,quantity:'2',effectiveDate:s.day,evidence:'Two inbound bundles refused, excluded from confirmed supply.'});
    const updated=await submitOperation(view,'suggest_stock_replenishment',request);
    assert.equal(updated.result.confirmedInbound,'1');assert.equal(updated.result.requiredQuantity,'12');
    console.log('P8AT signed-in Chromium netted seven usable and three confirmed inbound against a twenty-unit target, then raised replenishment from ten to twelve after two incoming units were refused.');
  }finally{await source.close();}
}
