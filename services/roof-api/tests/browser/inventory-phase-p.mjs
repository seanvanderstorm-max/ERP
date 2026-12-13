import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {openShelf,identifyLot} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening}=await openShelf(source,'P8P-TITLE',{thirdParty:'5'});
    const attribution=await source.save('assign_consignment_owner',{opening:operationPin(opening),ownerKind:'vendor',ownerName:'Synthetic Supply',quantity:'5',evidence:'Vendor tag sheets.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={attribution,quantity:'3',condition:'usable',effectiveDate:'2026-01-12',evidence:'Signed purchase release for three held units.'};
    const e=await submitOperation(view,'release_consignment_title',data);
    assert.deepEqual(e.data.attribution,operationPin(attribution));
    assert.equal(e.result.quantities.physical,'5');assert.equal(e.result.quantities.companyOwned,'3');assert.equal(e.result.quantities.thirdParty,'2');
    await checkOperationResult(view,e,{},['5','3','2']);
    await submitOperation(view,'release_consignment_title',{...data,quantity:'3',evidence:'Unsupported additional title claim.'},409);
    console.log('P8P signed-in Chromium transferred ownership of three out of five held bundles, verified physical stock remained five and rejected exceeding the vendor’s remaining stock.');
  }finally{await source.close();}
}
