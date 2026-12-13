import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison} from './scope-source-entry.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
const cited=['quantity','inclusion','waste_basis'];
const visible=['Quantity','Scope inclusion','Waste basis'];
export async function verifyFactDiscrepancies(page,fixture){
  for(const side of ['carrier','contractor']){
    const left=side==='carrier';
    await enterScopeSource(page,side,'Original '+side+' sheet',[
      {code:'RF',amount:'100.00',quantity:left?'10':'12',unit:'SQ',wasteBasis:left?'Carrier includes cuts':'Contractor includes field overage',
       prepare:async(group,n)=>{
         await group.getByText('Scope inclusion or exclusion',{exact:true}).click();
         await group.getByLabel('Scope status '+n,{exact:true}).selectOption(left?'excluded':'included');
         await group.getByLabel('Scope reason '+n,{exact:true}).fill(left?'Listed separately':'Included in field scope');
       }},
      {code:'FEE',amount:left?'25.00':'30.00'}, {code:'SAME',amount:'1.00',quantity:'2',unit:'EA'}
    ]);
  }
  const {cell}=await openScopeComparison(page);
  const reasons=await cell('RF','Review reasons');
  for(const label of visible)assert.ok(reasons.includes(label),reasons);
  assert.equal(await cell('RF','Amount difference'),'$0.00');
  for(const label of visible)assert.ok(!(await cell('SAME','Review reasons')).includes(label));
  const getSheet=p=>p.getByRole('region',{name:'Claim variance worksheet',exact:true});
  const sheet=getSheet(page);await button(sheet,'Open variance worksheet').click();
  await button(sheet,'Prepare variance worksheet').click();
  const toggle=sheet.getByRole('checkbox',{name:'Include source discrepancies at equal amounts',exact:true});
  assert.equal(await toggle.isChecked(),true);
  const row=code=>sheet.getByRole('group',{name:code,exact:true});
  await row('RF').waitFor();assert.equal(await row('SAME').count(),0);
  await toggle.uncheck();await row('RF').waitFor({state:'detached'});await row('FEE').waitFor();
  await toggle.check();await row('RF').waitFor();
  for(const code of ['RF','FEE']){
    await row(code).getByLabel('Disposition').selectOption('pursue_supplement');
    await row(code).getByLabel('Review note').fill(code==='RF'?'Investigate scope quantities but dollars agree':'Request supported five dollar difference');
  }
  const endpoint='/v1/claims/'+fixture.claim.id+'/variance-worksheet';
  const wait=(p)=>p.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===endpoint);
  const [prepared]=await Promise.all([wait(page),button(sheet,'Submit worksheet for review').click()]);
  assert.equal(prepared.status(),201,await prepared.text());
  const draft=(await prepared.json()).event;assert.equal(draft.reviewScope,'source_facts');
  const rf=draft.lines.find(l=>l.code==='RF');assert.equal(rf.differenceCents,'0');
  for(const reason of cited)assert.ok(rf.reviewReasons.includes(reason),reason);
  assert.equal(await button(sheet,'Approve variance worksheet').count(),0);
  await withClaimReviewer(page,fixture,async reviewer=>{
    const review=getSheet(reviewer);await button(review,'Open variance worksheet').click();
    await review.getByText(/Revision 1 · Prepared/).click();
    const line=review.getByRole('listitem').filter({hasText:'Investigate scope quantities but dollars agree'});
    for(const label of visible)assert.ok((await line.innerText()).includes(label),label);
    const [response]=await Promise.all([wait(reviewer),button(review,'Approve variance worksheet').click()]);
    assert.equal(response.status(),201,await response.text());
    const approved=(await response.json()).event;
    assert.notEqual(approved.actor,draft.actor);assert.deepEqual(approved.lines,draft.lines);
    await review.getByText(/Revision 2 · Approved/).waitFor();
  });
  await button(page,'Open supplements in Contracts').click();
  await button(page,'New supplement').click();
  await page.getByLabel('Supplement title').fill('Evidence-backed fee');
  await page.getByLabel('Requested amount observed').fill('5.00');await button(page,'Save supplement').click();
  const links=page.getByRole('region',{name:'Supplement worksheet links'});
  await button(links,'Open worksheet links').click();
  await links.getByRole('checkbox',{name:/FEE/}).check();
  assert.equal(await links.getByRole('checkbox',{name:/RF/}).count(),0);
  assert.equal(await links.getByRole('checkbox').count(),1);
  await button(links,'Link selected lines to supplement').click();await links.getByText('Linked $5.00 of approved lines.').waitFor();
  console.log('P7HN signed-in Chromium compared and independently approved equal-dollar scope facts, preserved the reasons on the worksheet, and linked only the positive $5 fee to a supplement.');
}
