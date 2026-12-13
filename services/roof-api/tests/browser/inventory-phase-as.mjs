import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehousePlanning} from '../../dist/tests/helpers/warehouse-planning.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehousePlanning(source),[first,second]=s.plans;
    const c=await source.save('reserve_job_stock',{opening:operationPin(s.opening),jobId:s.firstJob,quantity:'3',demandReference:'Existing reservation for first schedule.',effectiveDate:s.day,dueDate:s.through});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const values=(plan,qty)=>({...s.need(plan,qty),opening:s.opening});
    const one=await submitOperation(view,'record_scheduled_material_need',values(first,'5'));
    const two=await submitOperation(view,'record_scheduled_material_need',values(second,'4'));
    await submitOperation(view,'record_scheduled_material_need',{...values(first,'5'),evidence:'Same work package and bin a second time.'},409);
    const forecast=await submitOperation(view,'forecast_scheduled_demand',{opening:s.opening,cutoff:s.day,through:s.through});
    assert.equal(forecast.result.rows.length,2);
    for(const expected of [one,two])assert.ok(forecast.result.rows.some(row=>row.lines.some(e=>e.line.sha256===expected.sha256)));
    assert.ok(forecast.result.rows.some(row=>row.commitments.some(x=>x.sha256===c.sha256)));
    await checkOperationResult(view,forecast,{scheduled:'9',covered:'3',uncovered:'6'},[forecast.result.summary]);
    console.log('P8AS signed-in Chromium forecast demand from two actual approved roofing schedules, counted the three-unit job commitment once, and rejected a duplicate work-package line.');
  }finally{await source.close();}
}
