import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const stock=await source.seedStock('P8J-OWNERS',{usable:'0',damaged:'0',quarantined:'0',thirdParty:'5'});
    const opening=await source.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Five separately tagged outside-owned bundles.'});
    const who=(ownerKind,ownerName,quantity)=>({opening,ownerKind,ownerName,quantity,evidence:'Consignment sheet C27 '+ownerName});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const vendor=await submitOperation(view,'assign_consignment_owner',who('vendor','Synthetic Vendor','3'));
    await checkOperationResult(view,vendor,{unattributed:'2',ownerQuantity:'3'},['2','3']);
    await submitOperation(view,'assign_consignment_owner',who('homeowner','Synthetic Owner','3'),409);
    const owner=await submitOperation(view,'assign_consignment_owner',who('homeowner','Synthetic Owner','2'));
    await checkOperationResult(view,owner,{unattributed:'0',ownerQuantity:'2'},['0','2']);
    const pickup={attribution:owner,quantity:'1',effectiveDate:'2026-01-06',evidence:'Signed pickup of one homeowner bundle.'};
    const reclaimed=await submitOperation(view,'reclaim_consigned_stock',pickup);
    await checkOperationResult(view,reclaimed,{ownerQuantity:'1'},['1']);
    assert.equal(reclaimed.result.quantities.physical,'4');
    assert.equal(reclaimed.result.quantities.thirdParty,'4');
    assert.equal(reclaimed.result.quantities.companyOwned,'0');
    await submitOperation(view,'reclaim_consigned_stock',{...pickup,quantity:'2',evidence:'Unsupported pickup of two additional units.'},409);
    console.log('P8J signed-in Chromium separated vendor and homeowner quantities, rejected an over-allocation, and verified that the owner could reclaim one bundle within its supported balance.');
  }finally{await source.close();}
}

