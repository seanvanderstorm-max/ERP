import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {makeReviewedControl} from './wip-control-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyExternalControl(page,fixture){
  const first=await makeReviewedControl(page,fixture);
  const {area,path,position,day}=first;
  const originalAmounts=first.accepted.amounts;
  assert.equal(originalAmounts.differenceCents,'1537');
  const alternate=await makeReviewedControl(page,fixture,{position,amount:'3000.01',reference:'QB Work in Progress 422',subject:'corrected-control-reviewer'});
  assert.equal(alternate.accepted.amounts.differenceCents,'1');
  await area.getByLabel('Control edition',{exact:true}).fill(String(first.accepted.revision));
  const old=await readOnClick(page,path+'/revisions/'+first.accepted.revision,button(area,'Open historical control'));
  assert.equal(old.event.sha256,first.accepted.sha256);
  const historical=area.getByRole('region',{name:'Historical external control',exact:true});
  const amount=label=>historical.getByText(label,{exact:true}).locator('xpath=following-sibling::dd[1]');
  assert.match(await amount('RoofUs position').innerText(),/−\$3,?000\.00/);
  assert.match(await amount('External amount as reported').innerText(),/\$3,?015\.37/);
  assert.match(await amount('External amount on RoofUs basis').innerText(),/−\$3,?015\.37/);
  assert.match(await amount('Difference from external control').innerText(),/\$15\.37/);
  const [file]=await Promise.all([page.waitForEvent('download'),button(historical,'Download external control evidence').click()]);
  const hash=createHash('sha256');for await(const bytes of await file.createReadStream())hash.update(bytes);
  assert.equal(hash.digest('hex'),first.doc.version.sha256);
  const source=await readOnClick(page,position.path+'/revisions/'+position.accepted.revision,button(historical,'Open control position source'));
  assert.equal(source.event.sha256,position.accepted.sha256);assert.equal(source.event.cutoff,day);
  console.log('P7KO signed-in Chromium compared a dated QuickBooks report of $3,015.37 overbilled to the accepted $3,000 overbilling and independently verified the $15.37 difference. A corrected report differed by one cent. Both the original report bytes and accepted position remained accessible.');
}
