import assert from 'node:assert/strict';
import {enterScopeSource} from './scope-source-entry.mjs';

const cases=[
  {code:'INCREASE',carrier:['1.125','SQ'],contractor:['3.125','SQ'],difference:'+2 SQ'},
  {code:'DECREASE',carrier:['12.25','SQ'],contractor:['10.25','SQ'],difference:'−2 SQ'},
  {code:'SAME',carrier:['3.75','SQ'],contractor:['3.750','SQ'],difference:'0 SQ'},
  {code:'NO-MEASUREMENT',carrier:[],contractor:['5','SQ'],difference:'Missing measurement'},
  {code:'DIFFERENT-UNITS',carrier:['2','LF'],contractor:['2','SF'],difference:'Incompatible units'},
  {code:'CARRIER-ONLY',carrier:['5','SQ'],difference:'Missing measurement'}
];
const areaCases=[
  {code:'SQUARES-TO-FEET',carrier:['1.125','SQ'],contractor:['114.625','SF'],difference:'Conversion available',converted:'+2.125 SF'},
  {code:'FEET-TO-SQUARES',carrier:['225.001','SF'],contractor:['2.125','SQ'],difference:'Conversion available',converted:'−12.501 SF'}
];
const toggleName='Compare roofing squares in square feet';

async function enterSource(page,side,sourceRows){
  const rows=sourceRows.filter(row=>Object.hasOwn(row,side)).map(row=>{
    const [quantity,unit]=row[side];
    return {code:row.code,amount:row.contractor?'10.00':'0.00',quantity,unit};
  });
  const event=await enterScopeSource(page,side,'QTY-COMPARE-'+side,rows);
  assert.equal(event.subtotalCents,String(sourceRows.filter(row=>row.contractor).length*1000));
  return event;
}

export async function verifyQuantityDifferences(page,{phase}){
  const conversions=phase==='P7HB',rows=conversions?[...cases,...areaCases]:cases;
  const carrier=await enterSource(page,'carrier',rows);
  const comparison=page.getByRole('region',{name:'Claim scope comparison',exact:true});
  await comparison.getByRole('button',{name:'Compare carrier and contractor scope',exact:true}).click();
  const toggle=comparison.getByRole('checkbox',{name:toggleName,exact:true});
  await comparison.getByText('Enter the contractor scope to compare the line amounts.').waitFor();
  assert.equal(await toggle.count(),0);
  const contractor=await enterSource(page,'contractor',rows);
  const table=comparison.getByRole('table');
  await table.getByRole('columnheader',{name:'Quantity difference',exact:true}).waitFor();
  const headers=await table.getByRole('columnheader').allTextContents();
  const quantityColumn=headers.indexOf('Quantity difference'),amountColumn=headers.indexOf('Amount difference');
  assert.ok(quantityColumn>=0&&amountColumn>=0);
  const carrierColumn=headers.indexOf('Carrier estimate'),contractorColumn=headers.indexOf('Contractor scope');
  assert.ok(carrierColumn>=0&&contractorColumn>=0);
  async function checkRows(converted){
    for(const source of rows){
      const row=table.getByRole('row').filter({has:page.getByRole('rowheader',{name:source.code,exact:true})});
      const cells=row.locator(':scope > *');
      const expected=converted&&source.converted?source.converted:source.difference;
      const actual=await cells.nth(quantityColumn).innerText();
      if(!conversions&&['Missing measurement','Incompatible units'].includes(expected)){
        assert.ok([expected,'—'].includes(actual),source.code);
      }else assert.equal(actual,expected,source.code);
      assert.equal(await cells.nth(amountColumn).innerText(),'$0.00',source.code);
      if(source.converted){
        assert.ok((await cells.nth(carrierColumn).innerText()).split('\n').includes(source.carrier.join(' ')),source.code+' carrier source');
        assert.ok((await cells.nth(contractorColumn).innerText()).split('\n').includes(source.contractor.join(' ')),source.code+' contractor source');
      }
    }
    for(const event of [carrier,contractor]){
      const amount='$'+(Number(event.subtotalCents)/100).toFixed(2);
      await comparison.getByText(event.sourceReference+' · revision 1 · '+event.estimateDate+' · '+amount,{exact:false}).waitFor();
    }
  }
  await checkRows(false);
  if(conversions){
    await toggle.waitFor();assert.equal(await toggle.isChecked(),false);
    await toggle.check();await checkRows(true);
    await toggle.uncheck();await checkRows(false);
    await toggle.check();await checkRows(true);
    const editor=page.getByRole('region',{name:'Contractor scope',exact:true});
    await editor.getByRole('button',{name:'Revise contractor scope',exact:true}).click();
    const contractorRows=rows.filter(source=>source.contractor);
    for(const source of areaCases){
      const number=contractorRows.indexOf(source)+1;
      await editor.getByLabel('Unit '+number,{exact:true}).selectOption(source.carrier[1]);
    }
    await editor.getByRole('button',{name:'Save contractor scope',exact:true}).click();
    await comparison.getByText(contractor.sourceReference+' · revision 2',{exact:false}).waitFor();
    assert.equal(await toggle.count(),0,'No mixed area measurements remain in this revision.');
    console.log('P7HB signed-in Chromium toggled square-to-square-foot comparison in both directions, preserved exact signed fractional results, source quantities, dates and dollars, and distinguished unavailable comparisons.');
  }else{
    assert.equal(await toggle.count(),0);
    console.log('P7HA signed-in Chromium compared equal-dollar sources and verified +2 SQ, −2 SQ, 0 SQ and unavailable differences for missing measurements, mismatched units and absent lines.');
  }
}
