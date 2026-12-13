import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison,saveScopeSource} from './scope-source-entry.mjs';

const names=['Replacement cost value','Recoverable depreciation','Nonrecoverable depreciation','Stated actual cash value'];
const data=[
  {code:'ABOVE',carrier:['100.11','20.01','10.10','68.75'],contractor:['100.11','20.01','10.10','70.00']},
  {code:'BELOW',carrier:['100.11','20.01','10.10','73.25'],contractor:['100.11',undefined,undefined,'70.00']},
  {code:'ZERO',carrier:['0.00','0.00','0.00','0.00'],contractor:['0.00','0.00','0.00','0.00']},
  {code:'ONLY',carrier:['12.00',undefined,'0.00',undefined]}
];
const fields=['rcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','statedAcvCents'];
const reported=(status,differenceCents,missing=[])=>({status,differenceCents,missing});
export async function verifyLineCashValue(page){
  for(const side of ['carrier','contractor']){
    const lines=data.filter(row=>row[side]).map(row=>({
      code:row.code,amount:row.code==='ONLY'?'0.00':'55.00',
      sourceLocator:side+' statement / '+row.code,
      prepare:async(group,number)=>{
        await group.getByText('Line cash value check',{exact:true}).click();
        await group.getByText('Line depreciation',{exact:true}).click();
        for(const [i,amount] of row[side].entries()){
          if(amount!==undefined)await group.getByLabel(names[i]+' '+number,{exact:true}).fill(amount);
        }
      }
    }));
    const event=await enterScopeSource(page,side,'Cash values '+side+' 1',lines);
    assert.equal(event.subtotalCents,'16500');assert.equal(event.lines[2].rcvCents,'0');
    if(side==='carrier')assert.ok(!Object.hasOwn(event.lines[3],'statedAcvCents'));
  }
  const responsePromise=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/scope-comparison')&&r.request().method()==='GET');
  const {cell,panel}=await openScopeComparison(page);
  const response=await responsePromise;assert.equal(response.status(),200);
  const lines=(await response.json()).lines;
  const byCode=code=>lines.find(row=>row.code===code).cashValueCheck;
  assert.deepEqual(byCode('ABOVE'),{carrier:reported('difference','125'),contractor:reported('matches','0')});
  assert.deepEqual(byCode('BELOW'),{carrier:reported('difference','-325'),contractor:reported('unknown',null,fields.slice(1,3))});
  assert.deepEqual(byCode('ZERO'),{carrier:reported('matches','0'),contractor:reported('matches','0')});
  assert.deepEqual(byCode('ONLY'),{carrier:reported('unknown',null,[fields[1],fields[3]]),contractor:null});
  const above=await cell('ABOVE','Carrier estimate'),below=await cell('BELOW','Carrier estimate');
  assert.ok(above.includes('Calculated ACV $1.25 above stated ACV'),above);
  assert.ok(below.includes('Calculated ACV $3.25 below stated ACV'),below);
  assert.ok((await cell('ABOVE','Contractor scope')).includes('Matches stated ACV'));
  assert.ok((await cell('ZERO','Carrier estimate')).includes('Matches stated ACV'));
  const partial=await cell('BELOW','Contractor scope');
  assert.match(partial,/missing/i);assert.match(partial,/recoverable depreciation/i);assert.match(partial,/nonrecoverable depreciation/i);
  assert.equal(await cell('ONLY','Contractor scope'),'No line');
  assert.equal(await cell('ABOVE','Amount difference'),'$0.00');
  const editor=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await editor.getByRole('button',{name:'Revise carrier estimate',exact:true}).click();
  await editor.getByLabel('Carrier estimate reference',{exact:true}).fill('Cash values carrier 2');
  const group=editor.getByRole('group',{name:'Estimate line 1',exact:true});
  await group.getByText('Line cash value check',{exact:true}).click();
  assert.equal(await group.getByLabel('Stated actual cash value 1',{exact:true}).inputValue(),'68.75');
  await group.getByLabel('Stated actual cash value 1',{exact:true}).fill('70.00');
  const e=await saveScopeSource(page,'carrier');
  assert.equal(e.subtotalCents,'16500');
  await panel.getByText('Cash values carrier 2 · revision 2',{exact:false}).waitFor();
  assert.ok((await cell('ABOVE','Carrier estimate')).includes('Matches stated ACV'));
  await editor.getByRole('button',{name:'View estimate history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved estimate versions',exact:true}).locator('..');
  const old=history.locator(':scope > details').filter({hasText:'Cash values carrier 1'});
  await old.locator(':scope > summary').click();
  const source=await old.getByRole('listitem').filter({hasText:'Observed scope ABOVE'}).innerText();
  assert.ok(source.includes('Calculated ACV $1.25 above stated ACV')&&source.includes('carrier statement / ABOVE'),source);
  console.log('P7HJ signed-in Chromium reconciled both source values using exact cents, identified positive and negative differences and missing inputs, treated all stated zeroes as known, and retained the original ACV check after correction.');
}
