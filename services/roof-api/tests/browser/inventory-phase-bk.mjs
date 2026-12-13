import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {valuedWarehouse} from '../../dist/tests/helpers/warehouse-value-flow.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await valuedWarehouse(source),{cost}=await s.issue('5');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={source:cost,evidence:'Controller checked the original five-square issue and cost code.'};
    const transfer=await submitOperation(view,'handoff_inventory_job_cost',data);
    await checkOperationResult(view,transfer,{jobId:s.source.job.id,costCode:'roof',amountCents:'6000',quantity:'5',kind:'issue'},[transfer.result.summary]);
    await submitOperation(view,'handoff_inventory_job_cost',data,409);
    const url=new URL('/v1/jobs/'+s.source.job.id+'/inventory-cost-intake',page.url());
    const read=await page.request.get(url.href);assert.equal(read.status(),200,await read.text());
    const {items}=await read.json();assert.equal(items.length,1);
    assert.deepEqual(items[0].source,operationPin(cost));assert.equal(items[0].amountCents,'6000');
    assert.ok(items[0].receiptRefs.some(r=>r.admission.sha256===s.received.sha256&&r.receipt.sha256===s.source.receipt.sha256));
    await page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('button',{name:'Job costs',exact:true}).click();
    const panel=page.getByRole('region',{name:'Inventory job costs',exact:true});
    await panel.getByRole('button',{name:'Inventory job costs',exact:true}).click();
    await panel.getByRole('combobox',{name:/^Job for inventory costs/}).selectOption(s.source.job.id);
    const record=panel.getByRole('table',{name:'Delivered inventory costs',exact:true}).getByRole('row').filter({hasText:'$60.00'});
    await record.getByRole('cell',{name:'roof',exact:true}).waitFor();
    await record.getByText('Valuation edition '+cost.revision,{exact:true}).click();
    await record.getByText(cost.sha256,{exact:true}).waitFor();
    const receipt=s.source.receipt,document='/v1/material-receipts/'+receipt.recordId+'/versions';
    const [native]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===document),
      record.getByText('Receiving document · '+receipt.lineKey+' · Edition '+receipt.revision,{exact:true}).click()
    ]);
    assert.equal(native.status(),200,await native.text());
    const request=new URL(native.url());
    assert.equal(request.searchParams.get('limit'),'1');assert.equal(request.searchParams.get('afterVersion'),String(receipt.revision-1));
    const [version]=(await native.json()).records;assert.equal(version.number,receipt.revision);assert.equal(version.snapshotSha256,receipt.sha256);
    const line=version.snapshot.calculation.lines.find(row=>row.key===receipt.lineKey);
    assert.equal(line.received,'10');assert.equal(line.retained,'10');
    const proof=record.getByRole('group',{name:'Verified receiving document',exact:true});
    await proof.getByText(s.source.receiptSource.data.title,{exact:true}).waitFor();
    await proof.getByText(line.label+' · 10 squares received · 10 retained',{exact:true}).waitFor();
    await proof.getByText(receipt.sha256,{exact:true}).waitFor();
    console.log('P8BK signed-in Chromium delivered sixty dollars to the actual job cost code, verified the ten-square receiving document and exact retained edition from the job row, and rejected a second charge for the same stock issue.');
  }finally{await source.close();}
}
