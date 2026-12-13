import assert from 'node:assert/strict';
import {enterCarrierStatement,openDepreciationFrom} from './depreciation-file-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDepreciationFile(page,fixture){
  const sources=[];
  for(const [index,cap] of [null,'550.25','777.00','0.00'].entries()){
    sources.push(await enterCarrierStatement(page,fixture,{revision:index+1,cap,reference:'DEPR-STATEMENT-'+(index+1)}));
  }
  const {area,base}=await openDepreciationFrom(page,fixture,sources[1],async({area,select,items})=>{
    assert.equal(items.find(i=>i.revision===1).recoverableDepreciationCents,null);
    assert.equal(items.find(i=>i.revision===4).recoverableDepreciationCents,'0');
    assert.equal(await select.locator('option[value="1"]').evaluate(option=>option.disabled),true);
    await select.selectOption('4');assert.ok(await button(area,'Start depreciation file').isEnabled());
  });
  await area.getByText(/Recoverable maximum.*\$550\.25/).waitFor();
  await enterCarrierStatement(page,fixture,{revision:5,cap:'999.00',reference:'DEPR-STATEMENT-5'});
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===base+'/statement'),
    button(area,'View pinned carrier statement').click()]);
  const pinned=await r.json();assert.equal(pinned.currentStatementRevision,5);assert.equal(pinned.statement.sha256,sources[1].sha256);
  assert.equal(pinned.financialEffect,'none');
  const detail=area.getByRole('region',{name:'Pinned depreciation statement',exact:true});
  await detail.locator('summary').filter({hasText:'DEPR-STATEMENT-2'}).click();
  const text=await detail.innerText();assert.ok(text.includes('DEPR-STATEMENT-2'));assert.ok(text.includes('$550.25'));
  assert.ok(!text.includes('$999.00'));
  const handoff=page.getByRole('region',{name:'Current claim handoff',exact:true});
  const [reportResponse]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/claims/'+fixture.claim.id+'/handoff'),
    button(handoff,'Open claim handoff').click()]);
  const {report}=await reportResponse.json();
  assert.equal(report.depreciationFile.file.statement.sha256,sources[1].sha256);assert.equal(report.depreciationFile.file.recoverableMaximumCents,'55025');
  await handoff.getByText(/Preview captured/).waitFor();
  console.log('P7IS signed-in Chromium distinguished an unstated maximum from an explicit zero, opened a depreciation file against an earlier carrier statement for $550.25, and verified its original statement and claim handoff stayed pinned after a newer $999 statement.');
}
