import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {stockReceiptFixture} from '../../dist/tests/helpers/warehouse-receipt.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening,receipt,stock}=await stockReceiptFixture(source);
    const accepted=await source.save('receive_purchase_stock',{opening:operationPin(opening),receipt,quantity:'10',effectiveDate:'2026-10-19',evidence:'Received ten tagged company-owned squares on Oct 19.'});
    const proposed=await source.save('propose_stock_cost_policy',{itemClass:'Shingle',method:'moving_average',effectiveDate:'2026-01-01',evidence:'Synthetic warehouse policy.'});
    const policy=await source.save('approve_stock_cost_policy',{proposal:operationPin(proposed),review:'Confirmed policy date.'},'reviewer');
    const classification=await source.save('classify_stock_sku',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,policy:operationPin(policy),effectiveDate:'2026-01-01',evidence:'SKU belongs to shingle class.'},'reviewer');
    const second=await source.seedStock(stock.data.itemCode,{...stock.data,bin:'SECOND',usable:'0',damaged:'0',quarantined:'0',thirdParty:'0'});
    const secondOpening=await source.save('establish_opening_stock',{stockId:second.stockId,sourceRevision:second.revision,sourceSha256:second.sha256,reason:'Confirmed empty secondary rack.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={receipt:accepted,classification,unitCostCents:'100.00',evidence:'PO estimate is one hundred dollars per square.'};
    const provision=await submitOperation(view,'value_provisional_receipt',data);
    assert.deepEqual(provision.data.receipt,operationPin(accepted));assert.equal(provision.data.unitCostCents,'10000');
    await checkOperationResult(view,provision,{provisionalCents:'100000',baseQuantity:'10'},['10','squares']);
    assert.match(await view.panel.getByRole('group',{name:'Saved operation result'}).innerText(),/\$1,000\.00/);
    await submitOperation(view,'value_provisional_receipt',data,409);
    const movement=await submitOperation(view,'put_away_receipt',{receipt:accepted,destination:secondOpening,quantity:'1',effectiveDate:'2026-10-19',evidence:'One received square placed on secondary rack.'});
    const carry={movement,evidence:'Carry the original measured unit and provisional source price to the secondary rack.'};
    const cost=await submitOperation(view,'carry_stock_movement_cost',carry);
    assert.deepEqual(cost.data.movement,operationPin(movement));
    await checkOperationResult(view,cost,{fromPoolId:stock.stockId,toPoolId:second.stockId,carriedCents:'10000',baseQuantity:'1'},[cost.result.summary]);
    await submitOperation(view,'carry_stock_movement_cost',carry,409);
    console.log('P8BB signed-in Chromium valued ten received squares at $100 each, carried $100 across bins for one physical square, and prevented duplicate valuation of either event.');
  }finally{await source.close();}
}
