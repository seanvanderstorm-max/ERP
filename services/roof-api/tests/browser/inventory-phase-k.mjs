import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const stock=await source.seedStock('P8K-AVAILABLE',{usable:'12',damaged:'2',quarantined:'1',thirdParty:'5'});
    const opening=await source.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Count all custody and condition groups.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const event=await submitOperation(view,'assess_availability',{opening,committed:'4',commitmentReference:'Committed job allocation J-19.',effectiveDate:'2026-01-06'});
    await checkOperationResult(view,event,{usable:'12',damaged:'2',quarantined:'1',thirdParty:'5',committed:'4',available:'8'},['12','8','5']);
    assert.deepEqual(event.data.opening,operationPin(opening));
    await submitOperation(view,'assess_availability',{opening,committed:'9',commitmentReference:'Other conflicting job J-20',effectiveDate:'2026-01-06'},409);
    const release=await submitOperation(view,'release_evidenced_commitment',{assessment:event,quantity:'1',effectiveDate:'2026-01-07',evidence:'Returned one unit from job commitment J-19.'});
    await checkOperationResult(view,release,{committed:'3',available:'9'},['3','9']);
    console.log('P8K signed-in Chromium computed eight available bundles from twelve usable and four committed while preserving other ownership and condition groups.');
  }finally{await source.close();}
}

