import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {recordSignedJobChange,verifySignedJobChange} from './wip-change-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyApprovedPriceBridge(page,fixture){
  const setup=await createWipAssignment(page,fixture),path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/price-bridges/'+setup.assignment.cutoff;
  const add=await recordSignedJobChange(page,fixture,{ref:'CO-21',amount:'12500.00',description:'Additional roof drainage requested by customer.',privateDocument:true});
  const yes=await verifySignedJobChange(page,fixture,add);
  assert.equal(yes.data.evidence.sha256,add.copy.version.sha256);
  const deduct=await recordSignedJobChange(page,fixture,{ref:'CO-22',amount:'-1500.00',description:'Remove a prior allowance from the customer price.'});
  const panel=setup.panel.getByRole('region',{name:'Approved price bridge',exact:true});
  async function preview(){
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
      panel.getByRole('button',{name:/^(Open|Refresh) approved price bridge$/}).click()]);assert.equal(r.status(),200,await r.text());return (await r.json()).preview;
  }
  const before=await preview();assert.equal(before.openingCents,'10000000');assert.equal(before.closingCents,'11250000');
  assert.equal(before.changes.length,1);assert.ok(JSON.stringify(before.changes).includes(yes.sha256));
  const {event:first}=await savedCommand(page,path,()=>button(panel,'Save approved price bridge').click());
  await panel.getByRole('region',{name:'Saved price bridge edition 1',exact:true}).waitFor();
  const secondAuth=await verifySignedJobChange(page,fixture,deduct);
  const after=await preview();assert.equal(after.closingCents,'11100000');assert.equal(after.changeTotalCents,'1100000');
  assert.ok(JSON.stringify(after.changes).includes(secondAuth.sha256));
  await panel.getByLabel('Price bridge revision reason',{exact:true}).fill('Include the independently verified signed deduction.');
  const {event:second}=await savedCommand(page,path,()=>button(panel,'Save approved price bridge').click());
  assert.equal(second.previousSha256,first.sha256);
  await panel.getByRole('region',{name:'Saved price bridge edition 2',exact:true}).waitFor();
  await panel.getByLabel('Price bridge edition to open',{exact:true}).fill('1');
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path+'/revisions/1'),
    button(panel,'Open bridge edition').click()]);
  const old=(await r.json()).event;assert.equal(old.sha256,first.sha256);
  assert.ok(JSON.stringify(old).includes(yes.sha256));assert.ok(!JSON.stringify(old).includes(secondAuth.sha256));
  const historic=panel.getByRole('region',{name:'Historical approved price bridge',exact:true});
  await button(historic,'Open signed source CO-21').click();
  const source=historic.getByRole('region',{name:'Original price bridge source',exact:true});
  await source.getByText(add.description,{exact:true}).waitFor();
  const [download]=await Promise.all([page.waitForEvent('download'),button(source,'Download signed change evidence').click()]);
  const hash=createHash('sha256');for await(const bytes of await download.createReadStream())hash.update(bytes);
  assert.equal(hash.digest('hex'),add.copy.version.sha256);
  console.log('P7JS signed-in Chromium traced a $100,000 contract, a signed $12,500 addition and a $1,500 deduction to a $111,000 approved price, then reopened the original $112,500 bridge and its signed source.');
}
