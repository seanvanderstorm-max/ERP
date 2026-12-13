import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('5');
    const stock=await source.seedStock('roof',{bin:'B2',unit:'squares',usable:'3',damaged:'0',quarantined:'0',thirdParty:'0'});
    const alternate=await source.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Verified the three squares in bin B2.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={reservation,sourceBin:s.opening,quantity:'2',effectiveDate:s.day,evidence:'Scan origin shelf B4'};
    const first=await submitOperation(view,'pick_from_bin',data);
    assert.equal(first.result.remainingToPick,'3');assert.deepEqual(first.data.sourceBin,operationPin(s.opening));
    const second=await submitOperation(view,'pick_from_bin',{...data,sourceBin:alternate,quantity:'3',evidence:'Scan alternate shelf B2'});
    assert.deepEqual(second.data.sourceBin,operationPin(alternate));
    await checkOperationResult(view,second,{remainingToPick:'0',pickedQuantity:'3',fromStockId:stock.stockId},[second.result.summary]);
    await submitOperation(view,'pick_from_bin',{...data,quantity:'1',evidence:'Attempt to exceed the original five'},409);
    console.log('P8AA signed-in Chromium picked two squares from B4 and three from B2 for the same job, closed the original five-unit demand and prevented an additional pick.');
  }finally{await source.close();}
}
