import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const stock=await source.seedStock('P8I-LOT',{usable:'10',damaged:'0',quarantined:'0',thirdParty:'0'});
    const opening=await source.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Signed shelf observation for 10 bundles.'});
    const lot=(lot,quantity)=>({opening,lot,color:'gray',quantity,evidence:'Tagged wrap '+lot});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const a=await submitOperation(view,'allocate_stock_lot',lot('GRAY-A','6'));
    await checkOperationResult(view,a,{unallocated:'4'},['4']);
    await submitOperation(view,'allocate_stock_lot',lot('GRAY-B','5'),409);
    const b=await submitOperation(view,'allocate_stock_lot',lot('GRAY-B','4'));
    await checkOperationResult(view,b,{unallocated:'0'},['0']);
    assert.equal(b.data.lot,'GRAY-B');
    console.log('P8I signed-in Chromium allocated six and four units to two distinct gray lots, rejected excess allocation and retained zero unallocated.');
  }finally{await source.close();}
}

