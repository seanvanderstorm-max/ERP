import assert from 'node:assert/strict';
import {enterScopeSource,saveScopeSource} from './scope-source-entry.mjs';

const carrier={code:'RF',amount:'100.00',quantity:'19',unit:'SQ',measuredQuantity:'20',measuredUnit:'SQ',
  purchaseQuantity:'22',purchaseUnit:'SQ',wasteBasis:'Carrier diagram lists two additional roofing squares for cuts.'};
const contractor={code:'RF',amount:'100.00',quantity:'21',unit:'SQ',measuredQuantity:'2000',measuredUnit:'SF',
  purchaseQuantity:'65',purchaseUnit:'BDL',wasteBasis:'Supplier pack slip rounds to whole shingle bundles.'};
const revision={...carrier,measuredQuantity:'2000',measuredUnit:'SF',purchaseQuantity:'66',purchaseUnit:'BDL',
  wasteBasis:'Revised takeoff references supplier bundle rounding.'};
const fee={code:'TRIM',amount:'1.23'},measuredTrim={...fee,measuredQuantity:'42',measuredUnit:'LF'};
const facts=['quantity','unit','measuredQuantity','measuredUnit','purchaseQuantity','purchaseUnit','wasteBasis'];

function assertSaved(event,source,trim){
  assert.equal(event.subtotalCents,'10123');
  for(const [i,line] of [source,trim].entries()){
    const saved=event.lines[i];
    assert.equal(saved.amountCents,i===0?'10000':'123');
    for(const key of facts){
      assert.equal(Object.hasOwn(saved,key),Object.hasOwn(line,key),key+' source presence');
      assert.equal(saved[key],line[key],key);
    }
  }
}

function assertShown(text,source){
  assert.ok(text.includes(source.quantity+' '+source.unit),text);
  assert.ok(text.includes('Measured '+source.measuredQuantity+' '+source.measuredUnit),text);
  assert.ok(text.includes('Purchase '+source.purchaseQuantity+' '+source.purchaseUnit),text);
  assert.ok(text.includes('Waste basis')&&text.includes(source.wasteBasis),text);
  assert.ok(text.includes('$100.00'),text);
}

export async function verifyScopeWaste(page){
  const first=await enterScopeSource(page,'carrier','WASTE-DIAGRAM-1',[carrier,fee]);
  assertSaved(first,carrier,fee);
  assertSaved(await enterScopeSource(page,'contractor','WASTE-TAKEOFF-1',[contractor,measuredTrim]),contractor,measuredTrim);
  const comparison=page.getByRole('region',{name:'Claim scope comparison',exact:true});
  await comparison.getByRole('button',{name:'Compare carrier and contractor scope',exact:true}).click();
  const table=comparison.getByRole('table');
  await table.getByRole('columnheader',{name:'Quantity difference',exact:true}).waitFor();
  const headers=await table.getByRole('columnheader').allTextContents();
  function cell(code,heading){
    const idx=headers.indexOf(heading);assert.ok(idx>=0,heading);
    return table.getByRole('row').filter({has:page.getByRole('rowheader',{name:code,exact:true})}).locator(':scope > *').nth(idx);
  }
  async function checkComparison(activeCarrier){
    assertShown(await cell('RF','Carrier estimate').innerText(),activeCarrier);
    assertShown(await cell('RF','Contractor scope').innerText(),contractor);
    assert.equal(await cell('RF','Quantity difference').innerText(),'+2 SQ');
    assert.equal(await cell('RF','Amount difference').innerText(),'$0.00');
    const carrierTrim=await cell('TRIM','Carrier estimate').innerText(),contractorTrim=await cell('TRIM','Contractor scope').innerText();
    assert.doesNotMatch(carrierTrim,/Measured \d|Purchase \d/);
    assert.match(contractorTrim,/Measured 42 LF/);
    assert.doesNotMatch(contractorTrim,/Purchase \d/);
    assert.equal(await cell('TRIM','Quantity difference').innerText(),'Missing measurement');
  }
  await checkComparison(carrier);
  const editor=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await editor.getByRole('button',{name:'Revise carrier estimate',exact:true}).click();
  await editor.getByLabel('Carrier estimate reference',{exact:true}).fill('WASTE-DIAGRAM-2');
  const line=editor.getByRole('group',{name:'Estimate line 1',exact:true});
  await line.getByText('Measured quantity and waste',{exact:true}).click();
  const field=name=>line.getByLabel(name+' 1',{exact:true});
  for(const [name,key] of [['Quantity','quantity'],['Unit','unit'],['Measured quantity','measuredQuantity'],['Measured unit','measuredUnit'],
    ['Purchase quantity','purchaseQuantity'],['Purchase unit','purchaseUnit'],['Waste basis','wasteBasis']]){
    assert.equal(await field(name).inputValue(),carrier[key]);
  }
  await field('Measured quantity').fill(revision.measuredQuantity);
  await field('Measured unit').selectOption(revision.measuredUnit);
  await field('Purchase quantity').fill(revision.purchaseQuantity);
  await field('Purchase unit').selectOption(revision.purchaseUnit);
  await field('Waste basis').fill(revision.wasteBasis);
  const second=await saveScopeSource(page,'carrier');
  assert.equal(second.revision,2);assert.notEqual(first.sha256,second.sha256);assertSaved(second,revision,fee);
  await comparison.getByText('WASTE-DIAGRAM-2 · revision 2',{exact:false}).waitFor();
  await checkComparison(revision);
  await editor.getByRole('button',{name:'View estimate history',exact:true}).click();
  const history=editor.getByRole('heading',{name:'Saved estimate versions',exact:true}).locator('..');
  for(const [number,source] of [[1,carrier],[2,revision]]){
    const detail=history.locator('details').filter({hasText:'WASTE-DIAGRAM-'+number});
    await detail.locator('summary').click();
    const savedLine=detail.getByRole('listitem').filter({hasText:'Observed scope RF'});
    assertShown(await savedLine.innerText(),source);
  }
  console.log('P7HD signed-in Chromium verified distinct printed, measured and purchase quantities and units on both scopes, optional fields and waste evidence, and original dollar amounts across revisions.');
}
