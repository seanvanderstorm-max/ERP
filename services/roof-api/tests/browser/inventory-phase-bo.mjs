import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {valuedWarehouse} from '../../dist/tests/helpers/warehouse-value-flow.js';
import {openShelf} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await valuedWarehouse(source,'10','5',1000n,'1200');
    const returned=await source.save('return_supplier_stock',{receipt:operationPin(s.received),opening:operationPin(s.opening),quantity:'2',effectiveDate:s.day,evidence:'Two material squares returned on original terms.'});
    await source.save('value_supplier_stock_return',{returned:operationPin(returned),receipt:operationPin(s.provisional)},'reviewer');
    await openShelf(source,'FASTENER',{unit:'box',usable:'2'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={start:s.day,end:s.day,review:'Verified the quantity and cost rollforward by unit.'};
    await submitOperation(view,'review_stock_value_rollforward',{...data,start:'2026-10-19'},409);
    const r=await submitOperation(view,'review_stock_value_rollforward',data);
    const units=r.result.quantityByUnit;
    assert.deepEqual(units.map(x=>x.unit).sort(),['box','squares']);assert.equal(units.find(x=>x.unit==='squares').closing,'13');
    await checkOperationResult(view,r,{openingCents:'10000',increaseCents:'6000',decreaseCents:'2400',closingCents:'13600'},[r.result.summary]);
    console.log('P8BO signed-in Chromium reconciled a hundred-dollar opening, sixty-dollar addition and twenty-four-dollar return to 136 dollars, preserved thirteen closing squares and kept boxes in a separate quantity total.');
  }finally{await source.close();}
}
