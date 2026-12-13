import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehousePlanning} from '../../dist/tests/helpers/warehouse-planning.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehousePlanning(source),requirement=await source.save('record_scheduled_material_need',s.need(s.plans[0],'3'));
    const qualify=async(lot,color)=>{
      const allocation=await source.save('allocate_stock_lot',{opening:operationPin(s.opening),lot,color,quantity:'5',evidence:lot+' manufacturer label'});
      const certificate=await source.save('record_lot_warranty',{lot:operationPin(allocation),warranty:'Roof 30',certificate:lot+' warranty schedule',expiresOn:'2028-01-01'});
      return source.save('verify_lot_warranty',{certificate:operationPin(certificate),reason:'Compared manufacturer coverage and batch specification.'},'reviewer');
    };
    const a=await qualify('Lot A','Slate'),b=await qualify('Lot B','Brown');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={requirement,lot:'Lot A',color:'Slate',warranty:'Roof 30',specification:'Approved color schedule D',candidateA:a,candidateB:b,cutoff:s.day};
    const selected=await submitOperation(view,'compare_lot_compatibility',input);
    assert.deepEqual(selected.result.selected,a.data.lot);assert.match(selected.result.rows[1].reason,/Color mismatch/);
    await checkOperationResult(view,selected,{},[selected.result.summary]);
    const none=await submitOperation(view,'compare_lot_compatibility',{...input,warranty:'A different manufacturer warranty'});assert.equal(none.result.selected,null);
    console.log('P8AW signed-in Chromium selected the independently certified slate lot for a real work package, explained the brown lot exclusion, and produced no match when the warranty requirement changed.');
  }finally{await source.close();}
}
