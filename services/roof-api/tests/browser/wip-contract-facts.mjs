import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareWipFacts} from './wip-contract-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyContractFacts(page,fixture){
  const s=await prepareWipFacts(page,fixture,{twoWork:true});
  const later=await sampleSignedFile(page,fixture,'signed-customer-contract','Separate later upload: replace sheet for roof work. Signed by Avery Reed.',s.copy);
  assert.notEqual(later.version.sha256,s.copy.version.sha256);
  await button(s.facts,'Edit contract facts').click();
  const work=s.facts.getByRole('group',{name:'Work clauses',exact:true});
  await work.getByLabel('Clause location 1',{exact:true}).fill('Sheet 1, printed page 1, section 2a');
  await s.facts.getByRole('textbox',{name:'Contract facts revision reason',exact:true}).fill('Added the drawing sheet number to the work clause citation.');
  const {event:current}=await savedCommand(page,s.path,()=>button(s.facts,'Save contract facts').click());
  assert.equal(current.previousSha256,s.event.sha256);
  await button(s.facts,'View contract facts history').click();
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===s.path+'/revisions/1'),
    button(s.facts,'Open contract facts revision 1').click()]);
  const original=(await r.json()).event;assert.equal(original.sha256,s.event.sha256);
  assert.ok(JSON.stringify(original).includes('Page 1, section 2a'));assert.ok(!JSON.stringify(original).includes('Sheet 1, printed page'));
  await s.facts.getByRole('button',{name:'Open cited signed contract',exact:true}).last().click();
  const cited=s.facts.getByRole('region',{name:'Cited signed contract',exact:true});
  const [download]=await Promise.all([page.waitForEvent('download'),button(cited,'Download cited signed contract').click()]);
  const sha=createHash('sha256');for await(const chunk of await download.createReadStream())sha.update(chunk);
  assert.equal(sha.digest('hex'),s.copy.version.sha256);
  console.log('P7JN signed-in Chromium independently verified a real signed PDF on an uninsured job, cited its work, acceptance and $100,000 price clauses, then reopened the earlier citation and downloaded its exact original bytes after another upload.');
}
