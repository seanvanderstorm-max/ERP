import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {enterInventoryOperations,submitOperation,checkOperationResult,operationPin} from './inventory-operation-driver.mjs';
import {equipmentInput} from './inventory-equipment-fixture.mjs';

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  try{
    const view=await enterInventoryOperations(page,fixture.ctx.branchIds[0]);
    const original=equipmentInput(source),rented=equipmentInput(source,{tag:'LIFT-R28',serial:'RENT-628',ownership:'rented',ownerReference:'Synthetic weekly rental agreement A28'});
    const a=await submitOperation(view,'register_equipment',original);
    assert.equal(a.result.asset.serial,'FW-88017');assert.equal(a.result.asset.ownership,'owned');assert.equal(a.result.asset.holderId,source.reviewer.subject);
    const b=await submitOperation(view,'register_equipment',rented);
    const previousViewport=page.viewportSize();
    await page.setViewportSize({width:390,height:844});
    await checkOperationResult(view,b,{},['RENT-628','rented','Fort Worth yard']);
    const serial=view.panel.getByRole('group',{name:'Saved operation result',exact:true}).getByText('RENT-628',{exact:true});
    const geometry=[];
    for(const width of [...new Set([390,651,768,1024,1280,previousViewport?.width].filter(Boolean))]){
      await page.setViewportSize({width,height:844});
      geometry.push(await serial.evaluate((element,width)=>{
        const box=element.getBoundingClientRect();
        return {width,serialWidth:Math.round(box.width),left:Math.round(box.left),right:Math.round(box.right),pageWidth:document.documentElement.scrollWidth};
      },width));
    }
    console.log('Equipment receipt widths: '+JSON.stringify(geometry));
    assert.ok(geometry.every(g=>g.serialWidth>=60&&g.left>=0&&g.right<=g.width+1&&g.pageWidth<=g.width+1),'The equipment serial and receipt must fit each tested viewport.');
    if(previousViewport)await page.setViewportSize(previousViewport);
    await submitOperation(view,'register_equipment',{...rented,tag:'LIFT-OTHER',serial:'fw-88017'},409);
    const query='/v1/branches/'+fixture.ctx.branchIds[0]+'/equipment';
    const searchResult=await page.request.get(new URL(query+'?search=rent-628',page.url()).href);
    assert.equal(searchResult.status(),200,await searchResult.text());
    const matches=(await searchResult.json()).items;
    assert.equal(matches.length,1);assert.deepEqual(matches[0].equipment,operationPin(b));
    assert.notEqual(matches[0].equipment.recordId,a.recordId);
    await page.getByRole('button',{name:'Equipment register',exact:true}).click();
    await page.getByLabel('Find equipment',{exact:true}).fill('RENT-628');
    const [filtered]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===query&&new URL(r.url()).searchParams.get('search')==='RENT-628'),
      page.getByRole('button',{name:'Search equipment',exact:true}).click()]);
    assert.equal(filtered.status(),200,await filtered.text());
    const table=page.getByRole('table',{name:'Equipment register results',exact:true});
    const row=table.getByRole('row').filter({hasText:'RENT-628'});
    await row.waitFor();
    assert.match(await row.innerText(),/Fort Worth yard/);
    assert.equal(await table.getByRole('row').filter({hasText:'FW-88017'}).count(),0);
    console.log('P8BP signed-in Chromium registered distinct owned and rented lifts, rejected a duplicated serial, and looked up the rented asset’s current custody and yard.');
  }finally{await source.close();}
}

