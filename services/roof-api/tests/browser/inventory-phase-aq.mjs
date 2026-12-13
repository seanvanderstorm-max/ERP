import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {purchasingCommand} from '../../dist/src/purchasing/service.js';
import {transferFixture} from '../../dist/tests/helpers/warehouse-transfer.js';

async function inspectDispatch(page,source){
  const transfer=await transferFixture(source),approval=await transfer.approve();
  const shipment=await transfer.ship(approval,'4','Manifest AQ-2547, dock B at 8 AM.');
  const reports=page.getByRole('region',{name:'Inventory reports',exact:true});
  await reports.getByRole('button',{name:'Inventory reports',exact:true}).click();
  await reports.getByRole('combobox',{name:'Report',exact:true}).selectOption('transfer-reconciliation');
  await reports.getByLabel('Report cutoff',{exact:true}).fill(transfer.day);
  await reports.getByRole('button',{name:'View report',exact:true}).click();
  const row=reports.getByRole('table',{name:'Inventory report rows',exact:true}).getByRole('row').filter({hasText:'Main warehouse'});
  await row.locator('summary').filter({hasText:/^Open dispatch stock transfer · Edition 1$/}).click();
  const verified=row.getByRole('group',{name:'Verified transfer event',exact:true});
  await verified.getByText(shipment.data.evidence,{exact:true}).waitFor();
  await verified.getByText(shipment.sha256,{exact:true}).waitFor();
}

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const branch=fixture.ctx.branchIds[0];
    for(let i=1;i<=51;i++){
      const vendor={name:'Synthetic lead-time supplier '+i,contact:'Dispatcher',email:'',phone:'',address:'Fort Worth',terms:'Written delivery terms',state:'active'};
      await purchasingCommand(source.db.pool,source.admin,'vendor','create',{branchId:branch,vendor},'lead-time-vendor-'+i);
    }
    const view=await enterInventoryOperations(page,branch);
    const base=new URL('/v1/purchasing/vendors?limit=50',page.url());
    const first=await page.request.get(base.href);assert.equal(first.status(),200);
    const {nextCursor}=await first.json();assert.ok(nextCursor);
    base.searchParams.set('afterId',nextCursor);
    const rest=await page.request.get(base.href);assert.equal(rest.status(),200);
    const [v]=(await rest.json()).records,vendor={id:v.id,revision:v.revision};
    const revealSupplier=async()=>{
      await view.panel.getByRole('combobox',{name:'Inventory action',exact:true}).selectOption('set_supplier_lead_time');
      await view.panel.getByRole('button',{name:'Load more suppliers',exact:true}).click();
      await view.panel.getByRole('option',{name:new RegExp('^'+v.data.name+' ·')}).waitFor({state:'attached'});
    };
    const values={vendor,days:5,calendar:'weekdays',evidence:'Supplier confirms weekdays for standard deliveries.'};
    await revealSupplier();
    const normal=await submitOperation(view,'set_supplier_lead_time',values);
    assert.deepEqual(normal.data.vendor,vendor);
    const weekday=await submitOperation(view,'estimate_supplier_arrival',{terms:normal,orderDate:'2026-01-05'});
    await checkOperationResult(view,weekday,{expectedArrival:'2026-01-12',days:5},[weekday.result.summary]);
    await revealSupplier();
    const weekend=await submitOperation(view,'set_supplier_lead_time',{...values,calendar:'calendar_days',evidence:'Alternate seven-day supplier contract.'});
    const result=await submitOperation(view,'estimate_supplier_arrival',{terms:weekend,orderDate:'2026-01-05'});
    assert.deepEqual(result.data.terms,operationPin(weekend));assert.equal(result.result.expectedArrival,'2026-01-10');
    await inspectDispatch(page,source);
    console.log('P8AQ signed-in Chromium calculated weekday and calendar supplier arrivals, then opened the exact historical transfer edition and verified the dispatch manifest and checksum.');
  }finally{await source.close();}
}
