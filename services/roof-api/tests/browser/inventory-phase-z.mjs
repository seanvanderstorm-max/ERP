import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('4');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const picked=await submitOperation(view,'pick_reserved_stock',{reservation,quantity:'1',effectiveDate:s.day,evidence:'Picked the first square from the actual B4 bin.'});
    const payload={jobId:s.job,cutoff:s.day};
    const list=await submitOperation(view,'build_job_pick_list',payload);
    assert.deepEqual(list.data.jobId,s.job);assert.equal(list.result.rows.length,1);
    const [row]=list.result.rows;assert.deepEqual(row.reservation,operationPin(reservation));assert.equal(row.bin,'B4');assert.equal(row.itemCode,'roof');assert.equal(row.remaining,'3');
    assert.deepEqual(row.pickSources,[operationPin(picked)]);
    await checkOperationResult(view,list,{},['3','B4','roof']);
    const reports=page.getByRole('region',{name:'Inventory reports',exact:true});
    await reports.getByRole('button',{name:'Inventory reports',exact:true}).click();
    await reports.getByRole('combobox',{name:'Report',exact:true}).selectOption('job-pick-list');
    await reports.getByLabel('Report job',{exact:true}).selectOption(s.job.id);
    await reports.getByLabel('Report cutoff',{exact:true}).fill(s.day);
    await reports.getByRole('button',{name:'View report',exact:true}).click();
    const table=reports.getByRole('table',{name:'Inventory report rows',exact:true});
    const visible=table.getByRole('row').filter({hasText:'B4'});
    await visible.getByRole('cell',{name:'3',exact:true}).waitFor();
    await visible.getByRole('cell',{name:'roof',exact:true}).waitFor();
    const before=await submitOperation(view,'build_job_pick_list',{...payload,cutoff:'2026-01-01'});
    assert.deepEqual(before.result.rows,[]);
    console.log('P8Z signed-in Chromium picked one of four reserved squares and then generated the job pick list showing three outstanding, with the original pick, SKU and bin retained.');
  }finally{await source.close();}
}
