import assert from 'node:assert/strict';
import {enterScopeSource,saveScopeSource} from './scope-source-entry.mjs';

const samples=[
  {code:'UP',carrier:['0.1000','SQ'],contractor:['0.1125','SQ'],difference:'+$0.0125/SQ'},
  {code:'DOWN',carrier:['0.175','SQ'],contractor:['0.1625','SQ'],difference:'−$0.0125/SQ'},
  {code:'ZERO',carrier:['0','SQ'],contractor:['0.0000','SQ'],difference:'$0.00/SQ'},
  {code:'UNSTATED',carrier:[],contractor:['0','SQ'],difference:'Rate not stated'},
  {code:'DIFFERENT',carrier:['1','LF'],contractor:['1','SQ'],difference:'Different rate units'}
];

export async function verifyScopeRates(page){
  for(const side of ['carrier','contractor']){
    const lines=samples.map(({code,...sample})=>{
      const [rate,rateUnit]=sample[side];
      return {code,rate,rateUnit,amount:'10.00',...(code==='DOWN'?{quantity:'3.25',unit:'SQ'}:{})};
    });
    const event=await enterScopeSource(page,side,'RATE-'+side+'-1',lines);
    assert.equal(event.revision,1);
    assert.equal(event.subtotalCents,'5000');
    assert.ok(event.lines.every(line=>line.amountCents==='1000'));
    assert.ok(!Object.hasOwn(event.lines[0],'quantity'));
    assert.equal(event.lines[0].rateUnit,'SQ');
    assert.equal(event.lines[2].unitRateUsd,'0');
    if(side==='carrier')assert.ok(!Object.hasOwn(event.lines[3],'unitRateUsd'));
  }
  const comparison=page.getByRole('region',{name:'Claim scope comparison',exact:true});
  await comparison.getByRole('button',{name:'Compare carrier and contractor scope',exact:true}).click();
  const table=comparison.getByRole('table');
  await table.getByRole('columnheader',{name:'Unit rate difference',exact:true}).waitFor();
  const headers=await table.getByRole('columnheader').allTextContents();
  function cell(code,name){
    const column=headers.indexOf(name);assert.ok(column>=0,name);
    const row=table.getByRole('row').filter({has:page.getByRole('rowheader',{name:code,exact:true})});
    return row.locator(':scope > *').nth(column);
  }
  for(const {code,difference} of samples){
    assert.equal(await cell(code,'Unit rate difference').innerText(),difference,code);
    assert.equal(await cell(code,'Amount difference').innerText(),'$0.00',code);
  }
  assert.match(await cell('ZERO','Carrier estimate').innerText(),/Unit rate \$0\.00\/SQ/);
  assert.doesNotMatch(await cell('UNSTATED','Carrier estimate').innerText(),/Unit rate/);
  assert.match(await cell('UNSTATED','Contractor scope').innerText(),/Unit rate \$0\.00\/SQ/);
  assert.equal(await cell('UP','Quantity difference').innerText(),'Missing measurement');
  const editor=page.getByRole('region',{name:'Contractor scope',exact:true});
  await editor.getByRole('button',{name:'Revise contractor scope',exact:true}).click();
  assert.equal(await editor.getByLabel('Quantity 1',{exact:true}).inputValue(),'');
  assert.equal(await editor.getByLabel('Unit rate 1',{exact:true}).inputValue(),'0.1125');
  assert.equal(await editor.getByLabel('Rate unit 1',{exact:true}).inputValue(),'SQ');
  await editor.getByLabel('Unit rate 1',{exact:true}).fill('0.1');
  await editor.getByLabel('Contractor scope reference',{exact:true}).fill('RATE-contractor-2');
  const revised=await saveScopeSource(page,'contractor');
  assert.equal(revised.revision,2);
  assert.equal(revised.subtotalCents,'5000');
  assert.ok(!Object.hasOwn(revised.lines[0],'quantity'));
  await comparison.getByText('RATE-contractor-2 · revision 2',{exact:false}).waitFor();
  assert.equal(await cell('UP','Unit rate difference').innerText(),'$0.00/SQ');
  await editor.getByRole('button',{name:'View scope history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved scope versions',exact:true}).locator('..');
  for(const [revision,rate] of [[1,'$0.1125/SQ'],[2,'$0.10/SQ']]){
    const detail=history.locator('details').filter({hasText:'RATE-contractor-'+revision});
    await detail.locator('summary').click();
    const line=detail.getByRole('listitem').filter({hasText:'Observed scope UP'});
    const text=await line.innerText();
    assert.ok(text.includes('Unit rate '+rate),text);
    assert.ok(text.includes('$10.00'),text);
  }
  console.log('P7HC signed-in Chromium verified exact signed rate differences, differing rate units and blank versus zero, preserved the line amounts, and reopened two revisions of an unmeasured line with a stated rate.');
}
