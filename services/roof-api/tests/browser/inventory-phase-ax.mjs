import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {openShelf} from './inventory-stock-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),{opening}=await openShelf(source,'FLASH',{unit:'ft',usable:'8'});
    const rule=await source.save('propose_offcut_reuse_rule',{opening:operationPin(opening),use:'Edge flashing',minimumLength:'1',kerf:'0',specification:'Cutting rule Rev A.'});
    const allowed=await source.save('approve_offcut_reuse_rule',{rule:operationPin(rule),reason:'Verified kerf and eligible application.'},'reviewer');
    const piece=await source.save('register_measured_offcut',{opening:operationPin(opening),rule:operationPin(allowed),tag:'F-08',length:'8',effectiveDate:s.day,evidence:'Original label and tape measurement.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const input={piece,jobId:s.job,use:'Edge flashing',length:'5',effectiveDate:s.day,evidence:'Five-foot flashing required by the roofing crew.'};
    await submitOperation(view,'cut_offcut_for_job',{...input,use:'Unsupported structural splice'},409);
    const cut=await submitOperation(view,'cut_offcut_for_job',input);
    assert.equal(cut.recordId,piece.recordId);assert.equal(cut.result.quantities.usable,'3');assert.deepEqual(cut.data.piece,operationPin(piece));
    await checkOperationResult(view,cut,{remainingLength:'3',startingLength:'8',cutLength:'5',kerf:'0',tag:'F-08',jobId:s.job.id},[cut.result.summary]);
    await view.panel.getByRole('combobox',{name:'Inventory action',exact:true}).selectOption('register_measured_offcut');
    await submitOperation(view,'cut_offcut_for_job',{...input,piece:cut,evidence:'Second five-foot cut cannot fit the remaining three.'},409);
    console.log('P8AX signed-in Chromium cut five feet from an approved eight-foot offcut at zero kerf, retained the three-foot remainder under its own tag and blocked an incompatible use and an oversized cut.');
  }finally{await source.close();}
}
