import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const stock=await source.seedStock('P8H-CONVERSION');
    const other=await source.seedStock('P8H-UNRELATED');
    const proposal=await source.save('propose_unit_conversion',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,fromUnit:'case',basePerUnit:'12',evidence:'S-123 manufacturer package 12 bundles/case'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const event=await submitOperation(view,'approve_unit_conversion',{proposal,reason:'Verified part number and twelve bundles on the shipping label.'});
    assert.deepEqual(event.data.proposal,operationPin(proposal));
    await checkOperationResult(view,event,{basePerUnit:'12'},['12']);
    const convert={conversion:event,stockId:stock.stockId,sourceQuantity:'2',evidence:'Two cases on the warehouse purchase slip.'};
    await submitOperation(view,'convert_item_quantity',{...convert,stockId:other.stockId},409);
    const converted=await submitOperation(view,'convert_item_quantity',convert);
    await checkOperationResult(view,converted,{baseQuantity:'24',baseUnit:'bundle',itemCode:'P8H-CONVERSION'},['24','bundle','P8H-CONVERSION']);
    console.log('P8H signed-in Chromium applied the approved case conversion to make twenty-four bundles from two cases and rejected the same conversion for another SKU.');
  }finally{await source.close();}
}

