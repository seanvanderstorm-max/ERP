import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {stockReceiptFixture} from '../../dist/tests/helpers/warehouse-receipt.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {receipt,stock,opening}=await stockReceiptFixture(source);
    const intake=await source.save('receive_purchase_stock',{opening:operationPin(opening),receipt,quantity:'10',effectiveDate:'2026-10-18',evidence:'Warehouse dock intake of ten squares.'});
    const other=await source.seedStock(stock.data.itemCode,{...stock.data,bin:'North-B',usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'});
    const second=await source.save('establish_opening_stock',{stockId:other.stockId,sourceRevision:other.revision,sourceSha256:other.sha256,reason:'Second empty bin.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const first=await submitOperation(view,'put_away_receipt',{receipt:intake,destination:opening,quantity:'7',effectiveDate:'2026-10-18',evidence:'Put seven squares on dock bin.'});
    await checkOperationResult(view,first,{remainingToPlace:'3'},['3']);
    const transfer=(quantity)=>({receipt:intake,destination:second,quantity,effectiveDate:'2026-10-18',evidence:'Put remaining three into north bin B.'});
    await submitOperation(view,'put_away_receipt',transfer('4'),409);
    const last=await submitOperation(view,'put_away_receipt',transfer('3'));
    await checkOperationResult(view,last,{remainingToPlace:'0',destinationQuantity:'3'},['3','0']);
    assert.equal(last.result.destinationStockId,other.stockId);assert.equal(last.result.sourceStockId,stock.stockId);
    console.log('P8M signed-in Chromium placed seven received squares in one bin and three in another, rejected an excess putaway, and recovered both locations and the exhausted source.');
  }finally{await source.close();}
}
