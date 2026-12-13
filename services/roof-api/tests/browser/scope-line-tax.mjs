import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison,saveScopeSource} from './scope-source-entry.mjs';

const rows=[
  {code:'TAXED',carrier:{tax:'7.23',basis:'145.22',words:'Carrier worksheet materials'},contractor:{tax:'6.08',basis:'128.01',words:'Contractor product schedule'},difference:'−$1.15'},
  {code:'ZERO',carrier:{tax:'0.00'},contractor:{tax:'0.00',basis:'0.00',words:'Source explicitly lists zero'},difference:'$0.00'},
  {code:'BASIS-ONLY',carrier:{basis:'150.00',words:'Worksheet lists the taxable base only'},contractor:{tax:'0.00'},difference:'Tax not stated by both sources'},
  {code:'ONE-CENT',carrier:{tax:'0.00'},contractor:{tax:'0.01'},difference:'+$0.01'}
];
const labels={tax:'Stated tax',basis:'Taxable amount',words:'Tax basis'};
function taxEntry(values){
  return async(group,number)=>{
    await group.getByText('Line tax and basis',{exact:true}).click();
    for(const [key,value] of Object.entries(values))await group.getByLabel(labels[key]+' '+number,{exact:true}).fill(value);
  };
}
function verifyPrinted(text,source){
  for(const [key,name] of Object.entries(labels)){
    const value=source[key]===undefined?'not provided':(key==='words'?'':'$')+source[key];
    assert.ok(text.includes(name+' '+value),text);
  }
}

export async function verifyLineTax(page){
  for(const side of ['carrier','contractor']){
    const event=await enterScopeSource(page,side,side+' tax sheet 1',rows.map(entry=>({
      code:entry.code,amount:'150.00',prepare:taxEntry(entry[side])
    })));
    assert.equal(event.subtotalCents,'60000');
    assert.equal(event.lines[1].taxCents,'0');
    if(side==='carrier'){
      assert.ok(!Object.hasOwn(event.lines[1],'taxBasisCents'));
      assert.ok(!Object.hasOwn(event.lines[2],'taxCents'));
    }else assert.equal(event.lines[1].taxBasisCents,'0');
  }
  const {panel,cell}=await openScopeComparison(page);
  for(const entry of rows){
    verifyPrinted(await cell(entry.code,'Carrier estimate'),entry.carrier);
    verifyPrinted(await cell(entry.code,'Contractor scope'),entry.contractor);
    assert.ok((await cell(entry.code,'Tax difference')).includes(entry.difference),entry.code);
    assert.equal(await cell(entry.code,'Amount difference'),'$0.00');
  }
  const editor=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await editor.getByRole('button',{name:'Revise carrier estimate',exact:true}).click();
  await editor.getByLabel('Carrier estimate reference',{exact:true}).fill('carrier tax sheet 2');
  const line=editor.getByRole('group',{name:'Estimate line 1',exact:true});
  await line.getByText('Line tax and basis',{exact:true}).click();
  assert.equal(await line.getByLabel('Stated tax 1',{exact:true}).inputValue(),'7.23');
  assert.equal(await line.getByLabel('Taxable amount 1',{exact:true}).inputValue(),'145.22');
  assert.equal(await line.getByLabel('Tax basis 1',{exact:true}).inputValue(),rows[0].carrier.words);
  await line.getByLabel('Stated tax 1',{exact:true}).fill('6.08');
  const revised=await saveScopeSource(page,'carrier');
  assert.equal(revised.lines[0].taxCents,'608');assert.equal(revised.subtotalCents,'60000');
  await panel.getByText('carrier tax sheet 2 · revision 2',{exact:false}).waitFor();
  assert.ok((await cell('TAXED','Tax difference')).includes('$0.00'));
  await editor.getByRole('button',{name:'View estimate history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved estimate versions',exact:true}).locator('..');
  const prior=history.locator(':scope > details').filter({hasText:'carrier tax sheet 1'});
  await prior.locator(':scope > summary').click();
  verifyPrinted(await prior.getByRole('listitem').filter({hasText:'Observed scope TAXED'}).innerText(),rows[0].carrier);
  console.log('P7HH signed-in Chromium verified source-stated line tax, independent taxable amounts and wording, signed penny differences and missing versus zero, and preserved an earlier tax worksheet without changing line totals.');
}
