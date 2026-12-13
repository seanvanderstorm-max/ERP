import assert from 'node:assert/strict';
import {materialReceiptFixture} from '../../dist/tests/helpers/material-receipt-fixture.js';

export async function checkPurchaseOrderNumbers({db,login}){
  const fixture=await materialReceiptFixture(db);
  const number=fixture.ack.payload.document.purchaseOrderNumber;
  assert.match(number,/^PO-\d{6,}$/);
  const receipt=(await fixture.create()).result.record;
  const {page,context}=await login('purchasing-number-review',{open:false});
  try{
    const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();
    await page.getByLabel('Search by PO number, title, job or vendor').fill(number);
    const row=page.locator('.protected-records article').filter({hasText:number});
    assert.equal(await row.count(),1);
    await row.getByRole('button',{name:'Open purchase draft'}).click();
    await page.getByRole('heading',{level:2,name:new RegExp(number)}).waitFor();
    await page.getByRole('heading',{name:new RegExp('Purchase authorization & issuance.*'+number)}).waitFor();
    await nav.getByRole('button',{name:'Material receipts',exact:true}).click();
    const receiptRow=page.locator('.protected-records article').filter({hasText:receipt.data.packingSlipRef});
    assert.ok((await receiptRow.innerText()).includes(number));
    await receiptRow.getByRole('button',{name:'Open material receipt'}).click();
    await page.getByText(new RegExp(number+' · Packing slip')).waitFor();
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();
    await nav.getByRole('button',{name:'Material receipts',exact:true}).click();
    await page.getByRole('button',{name:'New material receipt'}).click();
    const source=page.getByLabel('Acknowledged supplier order',{exact:true});
    await source.selectOption(fixture.ack.id);
    assert.ok((await source.locator('option:checked').innerText()).includes(number));
  }finally{await context.close();}
}
