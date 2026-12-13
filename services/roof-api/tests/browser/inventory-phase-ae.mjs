import assert from 'node:assert/strict';
import {warehouseFrom} from '../../dist/tests/helpers/warehouse.js';
import {warehouseJobStock} from '../../dist/tests/helpers/warehouse-job-stock.js';
import {enterInventoryOperations,operationPin} from './inventory-operation-driver.mjs';

async function scanScreen(page,branch){
  const view=await enterInventoryOperations(page,branch);
  await view.panel.getByRole('combobox',{name:'Inventory action',exact:true}).selectOption('replay_field_scan');
  return {page,branch,base:view.base,screen:view.panel.getByRole('region',{name:'Field issue scans',exact:true})};
}

async function saveOffline(session,pick,day,reference){
  const {page,screen}=session;
  const form=screen.getByRole('form');
  await form.getByRole('combobox',{name:'Picked material source type',exact:true}).selectOption(pick.operation);
  await form.getByRole('combobox',{name:'Picked material',exact:true}).selectOption(pick.recordId);
  await form.getByLabel('Issue quantity',{exact:true}).fill('1');
  await form.getByLabel('Job cost code',{exact:true}).fill('ROOF-01');
  await form.getByLabel('Job issue date',{exact:true}).fill(day);
  await form.getByLabel('Field issue reference',{exact:true}).fill(reference);
  await page.context().setOffline(true);
  try{
    await form.getByRole('button',{name:'Save field scan',exact:true}).click();
    await screen.getByRole('button',{name:'Resend saved scan',exact:true}).waitFor();
    await screen.getByText('Scan saved on this device.',{exact:true}).waitFor();
  }finally{await page.context().setOffline(false);}
}

async function resend(session){
  const {screen,page,base}=session;
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),
    screen.getByRole('button',{name:'Resend saved scan',exact:true}).click()
  ]);
  return {code:response.status(),body:await response.json(),input:response.request().postDataJSON()};
}

export async function verifyInventoryPhase(page,fixture){
  const source=await warehouseFrom(fixture.db);
  const primary=page.context(),branch=fixture.ctx.branchIds[0];
  let otherDevice;
  try{
    const s=await warehouseJobStock(source),reservation=await s.reserve('2');
    const pick=await source.save('pick_reserved_stock',{reservation:operationPin(reservation),quantity:'2',effectiveDate:s.day,evidence:'Two squares staged for technician scans.'});
    let first=await scanScreen(page,branch);
    await saveOffline(first,pick,s.day,'Original offline scan for the first unit.');
    await page.reload();
    first=await scanScreen(page,branch);
    await first.screen.getByRole('button',{name:'Resend saved scan',exact:true}).waitFor();
    const endpoint=new URL(first.base,page.url()).href;
    let delivered;
    const dropAfterCommit=async route=>{
      if(route.request().method()!=='POST')return route.continue();
      const accepted=await route.fetch();assert.equal(accepted.status(),201,await accepted.text());
      delivered=(await accepted.json()).event;await route.abort('connectionreset');
    };
    await page.route(endpoint,dropAfterCommit);
    try{
      await first.screen.getByRole('button',{name:'Resend saved scan',exact:true}).click();
      await first.screen.getByRole('alert').waitFor();
    }finally{await page.unroute(endpoint,dropAfterCommit);}
    const restored=await resend(first);
    assert.equal(restored.code,200);assert.equal(restored.body.event.sha256,delivered.sha256);
    assert.equal(restored.body.event.result.quantities.usable,'9');
    await first.screen.getByText('No pending scans on this device.',{exact:true}).waitFor();
    const state=await primary.storageState();
    otherDevice=await primary.browser().newContext({storageState:{cookies:state.cookies,origins:[]}});
    const other=await otherDevice.newPage();other.setDefaultTimeout(15000);
    await other.goto(new URL('/workspace',page.url()).href);
    const second=await scanScreen(other,branch);
    await Promise.all([saveOffline(first,pick,s.day,'Remaining square observed on the first device.'),saveOffline(second,pick,s.day,'Remaining square observed on the second device.')]);
    const results=await Promise.all([resend(first),resend(second)]);
    assert.notEqual(results[0].input.data.deviceId,results[1].input.data.deviceId);
    assert.deepEqual(results.map(x=>x.code).sort(),[201,409]);
    const accepted=results.find(r=>r.code===201),conflict=results[0].code===409?first:second;
    assert.equal(accepted.body.event.result.quantities.usable,'8');assert.equal(accepted.body.event.result.remainingPick,'0');
    await conflict.screen.getByRole('alert').waitFor();
    await conflict.screen.getByRole('button',{name:'Resend saved scan',exact:true}).waitFor();
    console.log('P8AE signed-in Chromium saved an offline scan across reload, recovered a lost acknowledgment without double issue, and left a visible recoverable conflict when two independent devices tried for the final square.');
  }finally{await otherDevice?.close();await source.close();}
}
