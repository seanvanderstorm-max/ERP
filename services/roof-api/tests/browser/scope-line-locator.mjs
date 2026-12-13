import assert from 'node:assert/strict';
import {enterScopeSource,saveScopeSource} from './scope-source-entry.mjs';

export async function verifyLineSourceLocators(page){
  const locators={carrier:'Carrier worksheet 2, page 7 / row 12',contractor:'Bid B · west elevation / item 9'};
  const corrected='Carrier addendum A, page 8 / row 6';
  for(const [side,sourceLocator] of Object.entries(locators)){
    const event=await enterScopeSource(page,side,side+'-locator-1',[
      {code:'RF',amount:'180.00',sourceLocator:' '+sourceLocator+' '},{code:'TRIM',amount:'4.20'}
    ]);
    assert.equal(event.lines[0].sourceLocator,sourceLocator);
    assert.ok(!Object.hasOwn(event.lines[1],'sourceLocator'));
    assert.equal(event.subtotalCents,'18420');
  }
  const comparison=page.getByRole('region',{name:'Claim scope comparison',exact:true});
  await comparison.getByRole('button',{name:'Compare carrier and contractor scope',exact:true}).click();
  const table=comparison.getByRole('table');
  await table.getByRole('columnheader',{name:'Carrier estimate',exact:true}).waitFor();
  const headings=await table.getByRole('columnheader').allTextContents();
  const row=code=>table.getByRole('row').filter({has:page.getByRole('rowheader',{name:code,exact:true})});
  const cell=(code,heading)=>row(code).locator(':scope > *').nth(headings.indexOf(heading));
  async function check(carrierLocator){
    for(const [column,sourceLocator] of [['Carrier estimate',carrierLocator],['Contractor scope',locators.contractor]]){
      assert.ok((await cell('RF',column).innerText()).includes('Source locator '+sourceLocator),column);
      assert.doesNotMatch(await cell('TRIM',column).innerText(),/Source locator/);
    }
    assert.equal(await cell('RF','Amount difference').innerText(),'$0.00');
  }
  await check(locators.carrier);
  const editor=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await editor.getByRole('button',{name:'Revise carrier estimate',exact:true}).click();
  const reference=editor.getByLabel('Source locator 1',{exact:true});
  assert.equal(await reference.inputValue(),locators.carrier);
  assert.equal(await editor.getByLabel('Source locator 2',{exact:true}).inputValue(),'');
  await reference.fill(corrected);
  await editor.getByLabel('Carrier estimate reference',{exact:true}).fill('carrier-locator-2');
  const revised=await saveScopeSource(page,'carrier');
  assert.equal(revised.revision,2);assert.equal(revised.subtotalCents,'18420');
  await comparison.getByText('carrier-locator-2 · revision 2',{exact:false}).waitFor();
  await check(corrected);
  await editor.getByRole('button',{name:'View estimate history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved estimate versions',exact:true}).locator('..');
  for(const [number,sourceLocator] of [[1,locators.carrier],[2,corrected]]){
    const detail=history.locator('details').filter({hasText:'carrier-locator-'+number});
    await detail.locator('summary').click();
    const rf=await detail.getByRole('listitem').filter({hasText:'Observed scope RF'}).innerText();
    assert.ok(rf.includes('Source locator '+sourceLocator)&&rf.includes('$180.00'),rf);
    assert.doesNotMatch(await detail.getByRole('listitem').filter({hasText:'Observed scope TRIM'}).innerText(),/Source locator/);
  }
  console.log('P7HE signed-in Chromium verified independent carrier and contractor page/row references, optional unlocated lines, and retrieval of original and corrected locators from saved versions.');
}
