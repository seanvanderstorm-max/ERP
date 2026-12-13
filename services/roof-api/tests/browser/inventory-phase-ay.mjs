import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const s=await warehouseJobStock(source,'10');
    const lot=await source.save('allocate_stock_lot',{opening:operationPin(s.opening),lot:'OLD',color:'Gray',quantity:'9',evidence:'Pallet shows superseded product finish.'});
    const approve=async(method,quantity)=>{
      const p=await source.save('propose_surplus_disposition',{lot:operationPin(lot),method,quantity,effectiveDate:s.day,reason:'The manufacturer discontinued this finish.'});
      return source.save('review_surplus_disposition',{proposal:operationPin(p),decision:'approved',reason:'Verified lot eligibility and documented destination.'},'reviewer');
    };
    const disposal=await approve('scrap','4'),returned=await approve('supplier_return','3'),extra=await approve('supplier_return','2');
    const movement=await source.save('return_supplier_stock',{receipt:operationPin(s.admission),opening:operationPin(s.opening),quantity:'3',effectiveDate:s.day,evidence:'Supplier receipt references the obsolete batch.'});
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const scrapped=await submitOperation(view,'scrap_surplus_stock',{disposition:disposal,quantity:'2',effectiveDate:s.day,evidence:'Licensed waste ticket documents two units.'});
    assert.equal(scrapped.result.openQuantity,'2');assert.equal(scrapped.result.quantities.usable,'5');
    const data={disposition:returned,movement,quantity:'3',effectiveDate:s.day,evidence:'Return docket identifies batch OLD.'};
    const linked=await submitOperation(view,'link_surplus_movement',data);
    assert.equal(linked.status,'completed');assert.equal(linked.result.effect,undefined);
    await checkOperationResult(view,linked,{openQuantity:'0'},[linked.result.summary]);
    await submitOperation(view,'link_surplus_movement',{...data,disposition:extra,quantity:'1',evidence:'Cannot reuse the same three-unit supplier return.'},409);
    console.log('P8AY signed-in Chromium documented two obsolete units scrapped, matched a real three-unit supplier return once, and preserved the two remaining authorized disposal units.');
  }finally{await source.close();}
}
