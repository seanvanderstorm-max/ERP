import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await transferFixture(source),approval=await s.approve(),shipment=await s.ship(approval,'6');
    const received=await source.save('receive_stock_transfer',{shipment:operationPin(shipment),quantity:'3',effectiveDate:s.day,evidence:'Destination accepted three.'},'reviewer');
    const refused=await source.save('refuse_stock_transfer',{shipment:operationPin(shipment),quantity:'2',effectiveDate:s.day,evidence:'Destination rejected two.'},'reviewer');
    const restored=await source.save('receive_refused_transfer',{refusal:operationPin(refused),quantity:'2',effectiveDate:s.day,evidence:'Origin accepted the refused pair.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const details={transfer:s.request,cutoff:s.day};
    await submitOperation(view,'reconcile_stock_transfer',{...details,cutoff:'2026-01-01'},409);
    const control=await submitOperation(view,'reconcile_stock_transfer',details);
    for(const event of [s.request,approval,shipment,received,refused,restored])assert.ok(control.result.snapshotSources.some(row=>row.recordId===event.recordId&&row.sha256===event.sha256));
    await checkOperationResult(view,control,{dispatched:'6',received:'3',returned:'2',lost:'0',inTransit:'1'},[control.result.summary]);
    const reports=page.getByRole('region',{name:'Inventory reports',exact:true});
    await reports.getByRole('button',{name:'Inventory reports',exact:true}).click();
    await reports.getByRole('combobox',{name:'Report',exact:true}).selectOption('transfer-reconciliation');
    await reports.getByLabel('Report cutoff',{exact:true}).fill(s.day);
    await reports.getByRole('button',{name:'View report',exact:true}).click();
    const row=reports.getByRole('table',{name:'Inventory report rows',exact:true}).getByRole('row').filter({hasText:'Main warehouse'});
    for(const amount of ['6','3','2','1'])await row.getByRole('cell',{name:amount,exact:true}).first().waitFor();
    console.log('P8AO signed-in Chromium reconciled six units dispatched to three received, two returned and one in transit, traced all six native operation editions and rejected a cutoff before the transfer.');
  }finally{await source.close();}
}
