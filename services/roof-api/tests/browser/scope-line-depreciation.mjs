import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison,saveScopeSource} from './scope-source-entry.mjs';

const recoverable='Recoverable depreciation',nonrecoverable='Nonrecoverable depreciation';
const cases=[
  {code:'RF',carrier:['30.01','15.10'],contractor:['30.00','18.53'],differences:['−$0.01','+$3.43']},
  {code:'ZERO',carrier:['0.00'],contractor:['0.00','0.00'],differences:['$0.00','not stated by both sources']},
  {code:'PARTIAL',carrier:[undefined,'8.00'],contractor:['0.00'],differences:['not stated by both sources','not stated by both sources']}
];
function checkSource(text,values){
  for(const [i,label] of [recoverable,nonrecoverable].entries()){
    const amount=values[i]===undefined?'not provided':'$'+values[i];
    assert.ok(text.includes(label+' '+amount),text);
  }
}
export async function verifyLineDepreciation(page){
  for(const side of ['carrier','contractor']){
    const lines=cases.map(entry=>({
      code:entry.code,amount:'90.00',sourceLocator:side+' worksheet / '+entry.code,
      prepare:async(group,n)=>{
        await group.getByText('Line depreciation',{exact:true}).click();
        for(const [i,label] of [recoverable,nonrecoverable].entries()){
          if(entry[side][i]!==undefined)await group.getByLabel(label+' '+n,{exact:true}).fill(entry[side][i]);
        }
      }
    }));
    const e=await enterScopeSource(page,side,'depreciation '+side+' 1',lines);
    assert.equal(e.subtotalCents,'27000');assert.equal(e.lines[1].recoverableDepreciationCents,'0');
    assert.equal(Object.hasOwn(e.lines[1],'nonrecoverableDepreciationCents'),side==='contractor');
    if(side==='carrier')assert.equal(e.lines[2].nonrecoverableDepreciationCents,'800');
  }
  const {cell,panel}=await openScopeComparison(page);
  for(const entry of cases){
    for(const [side,title] of [['carrier','Carrier estimate'],['contractor','Contractor scope']]){
      const source=await cell(entry.code,title);
      checkSource(source,entry[side]);assert.ok(source.includes(side+' worksheet / '+entry.code),source);
    }
    const variance=await cell(entry.code,'Depreciation difference');
    assert.ok(variance.includes('Recoverable '+entry.differences[0]),variance);
    assert.ok(variance.includes('Nonrecoverable '+entry.differences[1]),variance);
    assert.equal(await cell(entry.code,'Amount difference'),'$0.00');
  }
  const editor=page.getByRole('region',{name:'Contractor scope',exact:true});
  await editor.getByRole('button',{name:'Revise contractor scope',exact:true}).click();
  const row=editor.getByRole('group',{name:'Scope line 1',exact:true});
  await row.getByText('Line depreciation',{exact:true}).click();
  const first=row.getByLabel(recoverable+' 1',{exact:true}),second=row.getByLabel(nonrecoverable+' 1',{exact:true});
  assert.equal(await first.inputValue(),'30.00');assert.equal(await second.inputValue(),'18.53');
  await first.fill('30.01');
  await editor.getByLabel('Contractor scope reference',{exact:true}).fill('depreciation contractor 2');
  const next=await saveScopeSource(page,'contractor');
  assert.equal(next.subtotalCents,'27000');assert.equal(next.lines[0].nonrecoverableDepreciationCents,'1853');
  await panel.getByText('depreciation contractor 2 · revision 2',{exact:false}).waitFor();
  const delta=await cell('RF','Depreciation difference');
  assert.ok(delta.includes('Recoverable $0.00')&&delta.includes('Nonrecoverable +$3.43'),delta);
  await editor.getByRole('button',{name:'View scope history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved scope versions',exact:true}).locator('..');
  const old=history.locator(':scope > details').filter({hasText:'depreciation contractor 1'});
  await old.locator(':scope > summary').click();
  checkSource(await old.getByRole('listitem').filter({hasText:'Observed scope RF'}).innerText(),cases[0].contractor);
  console.log('P7HI signed-in Chromium traced both depreciation amounts to their source line, distinguished absent amounts from zero, checked independently signed differences and retained the original calculation basis after correction.');
}
