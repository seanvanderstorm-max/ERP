import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {stockControlFixture} from '../../dist/tests/helpers/warehouse-control.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await stockControlFixture(source),report=await source.save('reconcile_stock_gl_control',s.data,'reviewer');
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const data={report,stockId:s.stock.stockId,cause:'timing',amountCents:'3.00',evidence:'Original external journal timing observation.'};
    const partial=await submitOperation(view,'explain_stock_control_difference',data);
    assert.equal(partial.result.movement.sha256,s.adjustment.sha256);assert.equal(partial.result.control.sha256,s.control.sha256);
    await checkOperationResult(view,partial,{remainingCents:'200'},[partial.result.summary]);
    const saved=view.panel.getByRole('group',{name:'Saved operation result',exact:true});
    await saved.getByText('Open external control observation · Edition '+s.control.revision,{exact:true}).click();
    const control=saved.getByRole('group',{name:'Verified external control',exact:true});
    await control.getByText(s.control.data.reference,{exact:true}).waitFor();
    await control.getByText(s.control.data.account,{exact:true}).waitFor();
    await control.getByText('$805.00',{exact:true}).waitFor();
    await control.getByText(s.control.sha256,{exact:true}).waitFor();
    await saved.getByText('Open stock movement · Edition '+s.adjustment.revision,{exact:true}).click();
    const movement=saved.getByRole('group',{name:'Verified stock movement',exact:true});
    await movement.getByText(s.adjustment.sha256,{exact:true}).waitFor();
    for(const [label,expected] of [['Base Quantity','2'],['Return Cost','$200.00'],['Remaining Value','$800.00']]){
      const term=movement.locator('dt').filter({hasText:new RegExp('^'+label+'$')});
      await term.waitFor();assert.equal(await term.evaluate(el=>el.nextElementSibling.textContent),expected,label);
    }
    await submitOperation(view,'explain_stock_control_difference',{...data,evidence:'Would exceed two unexplained dollars.'},409);
    const closed=await submitOperation(view,'explain_stock_control_difference',{...data,amountCents:'2.00',evidence:'Second supported timing observation.'});
    assert.equal(closed.result.remainingCents,'0');
    console.log('P8BN signed-in Chromium traced a five-dollar control difference to the exact stock movement and external control, explained it in two supported parts and prevented over-explanation.');
  }finally{await source.close();}
}
