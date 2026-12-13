import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {addSignedDocument,createAmendmentDraft,openAmendments} from './customer-amendment-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {reopenSavedClaim} from './scope-source-entry.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCustomerAmendment(page,fixture){
  const {supplement,doc,path,base,draft,title}=await createAmendmentDraft(page,fixture);
  const replacement=await addSignedDocument(fixture,doc);
  assert.notEqual(replacement.version.id,doc.version.id);assert.notEqual(replacement.version.sha256,doc.version.sha256);

  await button(page,'New evidence item').click();
  await page.getByLabel('Evidence item title').fill('Newer ventilation photo reference');
  await page.getByLabel('Evidence category').fill('Field report');
  await page.getByLabel('Observed evidence status').selectOption('obtained');
  await page.getByLabel('Evidence notes').fill('Reported after the customer amendment was drafted.');
  await savedCommand(page,'/v1/supplement-evidence',()=>button(page,'Save evidence item').click());
  await supplement.editions.getByText('Package source has changed since this edition.').waitFor();
  await supplement.editions.getByLabel('Preparer note').fill('Edition with later field reference');
  const newer=await savedCommand(page,supplement.base+'/package-editions',()=>button(supplement.editions,'Save package edition').click());
  assert.equal(newer.edition.revision,2);assert.notEqual(newer.edition.sha256,draft.supplementEdition.sha256);

  await reopenSavedClaim(page);
  const area=await openAmendments(page),url=path+'/'+draft.amendmentId;
  const [r]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===url),
    button(area,'Open amendment '+title).click()
  ]);
  assert.equal(r.status(),200,await r.text());
  const {latest}=await r.json();
  assert.equal(latest.sha256,draft.sha256);assert.deepEqual(latest.base,draft.base);
  assert.deepEqual(latest.supplementEdition,draft.supplementEdition);
  const detail=area.getByRole('region',{name:'Customer amendment detail',exact:true});
  await detail.waitFor();
  const text=await detail.innerText();
  assert.match(text,/\$18,?450\.67/);
  for(const value of ['ROOF-BASE-41','Alex Rivera',base.sha256,doc.version.id,doc.version.sha256,
    supplement.saved.edition.sha256,supplement.saved.edition.sourceSha256])assert.ok(text.includes(value),value+' missing from amendment detail');
  for(const value of [replacement.version.id,replacement.version.sha256,newer.edition.sha256])assert.ok(!text.includes(value),value+' replaced the original evidence');
  const [download]=await Promise.all([page.waitForEvent('download'),button(detail,'Download signed document version').click()]);
  const stream=await download.createReadStream(),digest=createHash('sha256');
  for await(const chunk of stream)digest.update(chunk);
  assert.equal(digest.digest('hex'),doc.version.sha256);
  console.log('P7HV signed-in Chromium linked a draft to an independently reviewed, externally signed base contract and a saved supplement, then reopened the original signer, amount, document version and both source checksums after newer editions were recorded.');
}
