import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {classifiedOpening} from './inventory-valuation-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const {opening,classification}=await classifiedOpening(source,'P8BA-COIL','10');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={opening,classification,supportedQuantity:'10',amountCents:'1000.00',evidence:'Independent opening stock control lists ten owned coils at $100.'};
    await submitOperation(view,'value_opening_stock',{...data,supportedQuantity:'9'},409);
    const event=await submitOperation(view,'value_opening_stock',data);
    assert.deepEqual(event.data.classification,operationPin(classification));
    assert.equal(event.data.amountCents,'100000');
    await checkOperationResult(view,event,{ownedQuantity:'10',stockValueCents:'100000'},['10']);
    const output=view.panel.getByRole('group',{name:'Saved operation result'});
    assert.match(await output.innerText(),/\$1,000\.00/);
    console.log('P8BA signed-in Chromium rejected nine units against ten owned, then valued ten at $1,000 and verified the exact one-hundred-thousand-cent stored control.');
  }finally{await source.close();}
}

