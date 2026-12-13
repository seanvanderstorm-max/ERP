import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehouseReplenishment} from '../../dist/tests/helpers/warehouse-replenishment.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseReplenishment(source),need=await source.save('suggest_stock_replenishment',s.data);
    const pack=async stock=>{
      const draft=await source.save('propose_unit_conversion',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,fromUnit:'pack',basePerUnit:'6',evidence:'Documented six-unit supplier pack.'});
      return source.save('approve_unit_conversion',{proposal:operationPin(draft),reason:'Checked exact SKU and package label.'},'reviewer');
    };
    const valid=await pack(s.to),other=await pack(await source.seedStock('UNRELATED-PACK'));
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={suggestion:need,conversion:valid,evidence:'Six individually counted units per sealed pack.'};
    await submitOperation(view,'size_supplier_pack_proposal',{...data,conversion:other},409);
    const proposal=await submitOperation(view,'size_supplier_pack_proposal',data);
    assert.deepEqual(proposal.data.suggestion,operationPin(need));
    await checkOperationResult(view,proposal,{requiredQuantity:'10',packs:'2',unitsPerPack:'6',proposedQuantity:'12',overage:'2'},[proposal.result.summary]);
    console.log('P8AU signed-in Chromium rounded a ten-unit requirement to two six-unit packs, displayed two units above demand, and prevented using another SKU’s pack rule.');
  }finally{await source.close();}
}
