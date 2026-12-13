import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison,saveScopeSource} from './scope-source-entry.mjs';

const included='Contractor bid section G includes removal and reset';
const excluded='Owner provides gutters under section G';
const updated='Carrier addendum 2 includes gutter replacement';
const summary='Scope inclusion or exclusion';

function enterStatus(status,reason){
  return async(group,number)=>{
    await group.getByText(summary,{exact:true}).click();
    await group.getByLabel('Scope status '+number,{exact:true}).selectOption(status);
    await group.getByLabel('Scope reason '+number,{exact:true}).fill(reason);
  };
}

export async function verifyScopeInclusion(page){
  for(const side of ['carrier','contractor']){
    const isCarrier=side==='carrier',status=isCarrier?'excluded':'included',reason=isCarrier?excluded:included;
    const saved=await enterScopeSource(page,side,'Terms-'+side+'-1',[
      {code:'GUTTER',amount:'15.25',prepare:enterStatus(status,reason)},
      {code:'ZERO',amount:'0.00',...(isCarrier?{}:{prepare:enterStatus('included','No separate charge')})}
    ]);
    assert.equal(saved.subtotalCents,'1525');
    assert.equal(saved.lines[0].scopeStatus,status);assert.equal(saved.lines[0].scopeReason,reason);
    assert.equal(Object.hasOwn(saved.lines[1],'scopeStatus'),!isCarrier);
    assert.equal(Object.hasOwn(saved.lines[1],'scopeReason'),!isCarrier);
  }
  const {panel,cell}=await openScopeComparison(page);
  const direct=(text,status,reason)=>assert.ok(text.includes(status+' · '+reason),text);
  direct(await cell('GUTTER','Carrier estimate'),'Excluded',excluded);
  direct(await cell('GUTTER','Contractor scope'),'Included',included);
  direct(await cell('ZERO','Contractor scope'),'Included','No separate charge');
  assert.doesNotMatch(await cell('ZERO','Carrier estimate'),/Included ·|Excluded ·/);
  assert.equal(await cell('GUTTER','Amount difference'),'$0.00');
  const editor=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await editor.getByRole('button',{name:'Revise carrier estimate',exact:true}).click();
  await editor.getByLabel('Carrier estimate reference',{exact:true}).fill('Terms-carrier-2');
  const line=editor.getByRole('group',{name:'Estimate line 1',exact:true});
  await line.getByText(summary,{exact:true}).click();
  const status=line.getByLabel('Scope status 1',{exact:true}),reason=line.getByLabel('Scope reason 1',{exact:true});
  assert.equal(await status.inputValue(),'excluded');assert.equal(await reason.inputValue(),excluded);
  await status.selectOption('included');await reason.fill(updated);
  const edition=await saveScopeSource(page,'carrier');
  assert.equal(edition.revision,2);assert.equal(edition.subtotalCents,'1525');
  await panel.getByText('Terms-carrier-2 · revision 2',{exact:false}).waitFor();
  direct(await cell('GUTTER','Carrier estimate'),'Included',updated);
  direct(await cell('GUTTER','Contractor scope'),'Included',included);
  await editor.getByRole('button',{name:'View estimate history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved estimate versions',exact:true}).locator('..');
  for(const [revision,caption,note] of [[1,'Excluded',excluded],[2,'Included',updated]]){
    const doc=history.locator(':scope > details').filter({hasText:'Terms-carrier-'+revision});
    await doc.locator(':scope > summary').click();
    const text=await doc.getByRole('listitem').filter({hasText:'Observed scope GUTTER'}).innerText();
    direct(text,caption,note);assert.ok(text.includes('$15.25'),text);
  }
  console.log('P7HG signed-in Chromium distinguished source-specific exclusions, inclusions and unstated scope on zero-dollar lines; original reasons and amounts remained available after a carrier revision.');
}
