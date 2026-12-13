import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const stock=await source.seedStock('P8F-ADJUST',{usable:'12',damaged:'0',quarantined:'0',thirdParty:'0'});
    const a=await source.recount(stock,'counter','10'),b=await source.recount(stock,'counter2','11');
    const adjudication=await source.save('adjudicate_recounts',{first:operationPin(a),second:operationPin(b),decision:'first',reason:'Count supervisor checked ten bundles.'});
    const proposal=await source.save('propose_quantity_adjustment',{adjudication:operationPin(adjudication),bookQuantity:'12',bookReference:'North-rack book 12, source 09A',reason:'Two fewer units than originally booked.'});
    const fields={proposal,reason:'Second supervisor authorized the two-unit shortage.'};
    const event=await submitOperation(view,'approve_quantity_adjustment',fields);
    await checkOperationResult(view,event,{previousQuantity:'12',verifiedQuantity:'10',delta:'-2',authorizedQuantity:'10'},['12','10','-2']);
    assert.deepEqual(event.data.proposal,operationPin(proposal));
    console.log('P8F signed-in Chromium authorized a two-unit shortage against a verified ten from book twelve and reopened the unchanged source-linked adjustment.');
  }finally{await source.close();}
}

