import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {stockControlFixture} from '../../dist/tests/helpers/warehouse-control.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await stockControlFixture(source);
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={control:s.control,review:'Independent comparison of the exact branch control and owned stock.'};
    const reconciled=await submitOperation(view,'reconcile_stock_gl_control',input);
    assert.deepEqual(reconciled.data.control,operationPin(s.control));
    assert.ok(reconciled.result.rows.some(r=>r.stockId===s.stock.stockId&&r.quantity==='8'));
    await checkOperationResult(view,reconciled,{controlCents:'80500',stockValueCents:'80000',differenceCents:'500',unvaluedPositions:0,disposition:'needs_review'},[reconciled.result.summary]);
    await submitOperation(view,'reconcile_stock_gl_control',input,409);
    console.log('P8BM signed-in Chromium compared the independent 805-dollar branch control to eight units worth eight hundred dollars, reported the positive five-dollar difference and prevented duplicate reconciliation.');
  }finally{await source.close();}
}
