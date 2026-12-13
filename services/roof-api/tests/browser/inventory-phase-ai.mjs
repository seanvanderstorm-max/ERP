import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),approval=await s.approve(),shipment=await s.ship(approval,'4');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const snapshot=await submitOperation(view,'review_stock_in_transit',{cutoff:s.day});
    const [row]=snapshot.result.rows;
    assert.equal(row.origin,'Main warehouse');assert.equal(row.destination,'Crew truck');assert.equal(row.inTransit,'4');
    assert.equal(row.events.at(-1).sha256,shipment.sha256);assert.equal(shipment.result.quantities.companyOwned,'6');
    await checkOperationResult(view,snapshot,{},[snapshot.result.summary]);
    const reports=page.getByRole('region',{name:'Inventory reports',exact:true});
    await reports.getByRole('button',{name:'Inventory reports',exact:true}).click();
    await reports.getByRole('combobox',{name:'Report',exact:true}).selectOption('in-transit');
    await reports.getByLabel('Report cutoff',{exact:true}).fill(s.day);
    await reports.getByRole('button',{name:'View report',exact:true}).click();
    const visible=reports.getByRole('table',{name:'Inventory report rows',exact:true}).getByRole('row').filter({hasText:'Main warehouse'});
    await visible.getByRole('cell',{name:'Crew truck',exact:true}).waitFor();
    await visible.getByRole('cell',{name:'4',exact:true}).first().waitFor();
    await reports.getByLabel('Report cutoff',{exact:true}).fill('2026-01-14');
    await reports.getByRole('button',{name:'View report',exact:true}).click();
    await reports.getByText('No matching records.',{exact:true}).waitFor();
    console.log('P8AI signed-in Chromium found the four dispatched units in the dated transit report, traced their shipment between both locations, and verified they disappeared at a cutoff before departure.');
  }finally{await source.close();}
}
