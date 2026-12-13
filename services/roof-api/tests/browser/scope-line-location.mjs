import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison} from './scope-source-entry.mjs';

function line(location,amount){
  return {code:'RF',amount,prepare:async(group,number)=>group.getByLabel('Roof location '+number,{exact:true}).fill(location)};
}
export async function verifyLineLocation(page){
  const plain={code:'TRIP',amount:'12.00'};
  const carrier=await enterScopeSource(page,'carrier','Roof plans',[
    line('East slope','100.00'),line('West slope','200.00'),plain
  ]);
  const contractor=await enterScopeSource(page,'contractor','Roof proposal',[
    line('WEST SLOPE','198.00'),line('east   SLOPE','101.00'),line('North slope','3.00'),plain
  ]);
  assert.deepEqual(carrier.lines.map(l=>l.code),['RF','RF','TRIP']);
  assert.deepEqual(carrier.lines.map(l=>l.roofLocation),['East slope','West slope',undefined]);
  assert.equal(contractor.subtotalCents,'31400');assert.equal(carrier.subtotalCents,'31200');
  const response=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/scope-comparison'));
  const {cell,panel}=await openScopeComparison(page),snapshot=await (await response).json();
  const decisions=[
    {location:'East slope',diff:'+$1.00',action:'pursue_supplement',note:'Check east slope quote'},
    {location:'West slope',diff:'−$2.00',action:'accept_difference',note:'Accept west slope source scope'},
    {location:'North slope',diff:'+$3.00',action:'pursue_supplement',note:'New north slope work'}
  ];
  assert.equal(snapshot.lines.length,4);
  for(const d of decisions){
    const label='RF · '+d.location;
    assert.equal(await cell(label,'Amount difference'),d.diff,label);
    const current=snapshot.lines.find(l=>l.roofLocation===d.location);
    assert.ok(current);assert.equal(current.sourceCode,'RF');
    assert.equal(current.code,'RF@'+Buffer.from(d.location.toLowerCase(),'utf8').toString('hex'));
  }
  assert.equal(await cell('TRIP','Amount difference'),'$0.00');
  assert.equal(await cell('RF · North slope','Carrier estimate'),'No line');
  assert.ok((await cell('RF · West slope','Contractor scope')).includes('WEST SLOPE'));
  assert.match(await cell('RF · East slope','Contractor scope'),/east\s+SLOPE/);
  assert.equal(await panel.getByText(/^RF@[a-f\d]+$/).count(),0);

  const sheet=page.getByRole('region',{name:'Claim variance worksheet',exact:true});
  const click=name=>sheet.getByRole('button',{name,exact:true}).click();
  await click('Open variance worksheet');await click('Prepare variance worksheet');
  for(const d of decisions){
    const group=sheet.getByRole('group',{name:'RF · '+d.location,exact:true});
    await group.getByLabel('Disposition').selectOption(d.action);await group.getByLabel('Review note').fill(d.note);
  }
  const [submitted]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/variance-worksheet')),
    click('Submit worksheet for review')
  ]);
  assert.equal(submitted.status(),201,await submitted.text());
  const worksheet=(await submitted.json()).event;
  for(const d of decisions){
    const chosen=worksheet.lines.find(l=>l.code===snapshot.lines.find(l=>l.roofLocation===d.location).code);
    assert.ok(chosen,d.location);assert.equal(chosen.note,d.note);assert.equal(chosen.disposition,d.action);
  }
  await sheet.getByText('Awaiting independent approval.').waitFor();
  const editor=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await editor.getByRole('button',{name:'View estimate history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved estimate versions',exact:true}).locator('..');
  await history.locator('summary').filter({hasText:'Revision 1'}).click();
  for(const [location,amount] of [['East slope','$100.00'],['West slope','$200.00']]){
    const item=history.getByRole('listitem').filter({hasText:'RF · '+location});
    assert.ok((await item.innerText()).includes(amount),location);
  }
  console.log('P7HK signed-in Chromium matched repeated RF codes by normalized roof location, kept source spellings and original amounts, and submitted separate worksheet decisions for east, west and unmatched north slopes.');
}
