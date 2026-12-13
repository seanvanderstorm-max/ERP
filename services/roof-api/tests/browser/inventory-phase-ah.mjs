import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),approval=await s.approve(),view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={approval,quantity:'4',effectiveDate:s.day,evidence:'First truck manifest with four units.'};
    const first=await submitOperation(view,'dispatch_stock_transfer',input);
    assert.deepEqual(first.data.approval,operationPin(approval));assert.equal(first.result.quantities.usable,'6');
    await checkOperationResult(view,first,{remainingToDispatch:'2',transitChange:'4'},[first.result.summary]);
    await submitOperation(view,'dispatch_stock_transfer',{...input,quantity:'3',evidence:'Manifest exceeds remaining two.'},409);
    const last=await submitOperation(view,'dispatch_stock_transfer',{...input,quantity:'2',evidence:'Second truck manifest.'});
    assert.equal(last.result.remainingToDispatch,'0');assert.equal(last.result.quantities.usable,'4');
    console.log('P8AH signed-in Chromium dispatched an approved six-unit transfer in two loads, confirmed four in transit after the first load and prevented sending more than the two still approved.');
  }finally{await source.close();}
}
