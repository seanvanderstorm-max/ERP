import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('3');
    await source.save('reserve_job_stock',{opening:operationPin(s.opening),jobId:s.job,quantity:'2',demandReference:'Later outstanding job demand',effectiveDate:s.day,dueDate:'2026-10-25'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const query={cutoff:'2026-10-23'};
    const due=await submitOperation(view,'review_overdue_reservations',query);
    assert.equal(due.result.rows.length,1);assert.deepEqual(due.result.rows[0].reservation,operationPin(reservation));
    assert.equal(due.result.rows[0].remaining,'3');
    await checkOperationResult(view,due,{},['3']);
    const reports=page.getByRole('region',{name:'Inventory reports',exact:true});
    await reports.getByRole('button',{name:'Inventory reports',exact:true}).click();
    await reports.getByRole('combobox',{name:'Report',exact:true}).selectOption('overdue-reservations');
    await reports.getByLabel('Report cutoff',{exact:true}).fill(query.cutoff);
    await reports.getByRole('button',{name:'View report',exact:true}).click();
    const visible=reports.getByRole('table',{name:'Inventory report rows',exact:true}).getByRole('row').filter({hasText:'B4'});
    await visible.getByRole('cell',{name:'3',exact:true}).first().waitFor();
    const extension=await submitOperation(view,'resolve_overdue_reservation',{reservation,decision:'extend',effectiveDate:'2026-10-23',dueDate:'2026-10-26',reason:'Rescheduled crew work order.'});
    await checkOperationResult(view,extension,{dueDate:'2026-10-26'},['2026-10-26']);
    const updated=await submitOperation(view,'review_overdue_reservations',query);
    assert.deepEqual(updated.result.rows,[]);
    await reports.getByRole('button',{name:'View report',exact:true}).click();
    await reports.getByText('No matching records.',{exact:true}).waitFor();
    console.log('P8Y signed-in Chromium found only the overdue three-unit commitment, extended it and verified it disappeared from the dated queue.');
  }finally{await source.close();}
}
