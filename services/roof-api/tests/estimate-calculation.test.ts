import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateEstimate} from '../src/estimates/calculation.js';
import {costLine,explicitTax,assembly} from './helpers/estimate-data.js';
test('exact independent estimate fixture separates cost, markup, discount, line tax and profit',()=>{
 const r=calculateEstimate({assemblies:assembly([costLine(),costLine('labor',{category:'labor',quantity:'3',unit:'hour',wastePercent:'0',unitCost:'20',pricing:{mode:'manual',markupPercent:null,unitPrice:'50'},taxClass:'non_taxable'})]),discount:'25',taxPolicy:explicitTax},{findings:{measurements:[]}});
 // 10 * 1.10 * $100 = $1100 cost, 25% markup -> $1375 sales; labor $60 cost/$150 sales.
 // $25 discount allocates $22.54/$2.46; taxable $1352.46 * 8.25% = $111.58.
 assert.equal(r.costCents,'116000');assert.equal(r.salesSubtotalCents,'152500');assert.equal(r.discountCents,'2500');assert.equal(r.netSalesCents,'150000');assert.equal(r.taxCents,'11158');assert.equal(r.totalCents,'161158');assert.equal(r.grossProfitCents,'34000');assert.equal(r.marginBps,'2267');assert.deepEqual(r.unresolved,[]);
 assert.equal(r.lines[0]!.discountCents,'2254');assert.equal(r.lines[1]!.discountCents,'246');
});

test('discount and tax conservation holds under line reordering and supported amount bounds',()=>{
 const source={findings:{measurements:[]}};
 for(let n=1;n<=80;n++){
  const prices=[n*17+3,n*11+9,n*7+5],discount=n*3;
  const lines=prices.map((cents,i)=>costLine('line'+i,{quantity:'1',wastePercent:'0',unitCost:(cents/100).toFixed(2),pricing:{mode:'markup',markupPercent:'0',unitPrice:null}}));
  const input={assemblies:assembly(lines),discount:(discount/100).toFixed(2),taxPolicy:{status:'explicit',ratePercent:'100',reason:'Conservation fixture'}};
  const first=calculateEstimate(input,source),second=calculateEstimate({...input,assemblies:assembly([...lines].reverse())},source),subtotal=prices.reduce((a,b)=>a+b,0);
  assert.equal(first.costCents,String(subtotal));assert.equal(first.netSalesCents,String(subtotal-discount));assert.equal(first.taxCents,String(subtotal-discount));assert.equal(first.totalCents,String((subtotal-discount)*2));assert.equal(first.grossProfitCents,String(-discount));
  assert.equal(first.lines.reduce((n,l)=>n+BigInt(l.discountCents),0n),BigInt(discount));assert.deepEqual(Object.fromEntries(first.lines.map(l=>[l.key,l.discountCents])),Object.fromEntries(second.lines.map(l=>[l.key,l.discountCents])));
 }
 const maximum={assemblies:assembly([costLine('max',{quantity:'1000000',wastePercent:'0',unitCost:'1000000',pricing:{mode:'markup',markupPercent:'0',unitPrice:null},taxClass:'non_taxable'})]),discount:'0',taxPolicy:{status:'not_applicable',ratePercent:null,reason:'Boundary fixture'}};
 assert.equal(calculateEstimate(maximum,source).totalCents,'100000000000000');assert.throws(()=>calculateEstimate({...maximum,assemblies:assembly([...maximum.assemblies[0]!.lines,costLine('over')])},source));
});
test('fractional unit cost, rational waste, half-cent rounding and stable discount allocation',()=>{
 const r=calculateEstimate({assemblies:assembly([costLine('b',{quantity:'1',wastePercent:'0',unitCost:'0.005',pricing:{mode:'manual',markupPercent:null,unitPrice:'0.01'}}),costLine('a',{quantity:'1',wastePercent:'0',unitCost:'0.0049',pricing:{mode:'manual',markupPercent:null,unitPrice:'0.01'}})]),discount:'0.01',taxPolicy:{status:'explicit',ratePercent:'100',reason:'Fixture'}},{findings:{measurements:[]}});
 assert.equal(r.costCents,'1');assert.equal(r.lines.find(l=>l.key==='a')!.discountCents,'1');assert.equal(r.taxCents,'1');assert.equal(r.totalCents,'2');
 const fractional=calculateEstimate({assemblies:assembly([costLine('fraction',{quantity:'0.333333',wastePercent:'12.5',unitCost:'0.1234',pricing:{mode:'manual',unitPrice:'0.2345',markupPercent:null},taxClass:'non_taxable'})]),discount:'0',taxPolicy:{status:'not_applicable',ratePercent:null,reason:'Fixture'}},{findings:{measurements:[]}});
 assert.equal(fractional.costCents,'5');assert.equal(fractional.netSalesCents,'9');assert.equal(fractional.totalCents,'9');
});
test('unresolved facts stay null, verified quantities match their pinned source, unsafe inputs fail',()=>{
 const source={findings:{measurements:[{label:'Area',value:10,unit:'squares',basis:'verified',method:'Field measure'}]}};
 const base={assemblies:assembly([costLine()]),discount:'0',taxPolicy:explicitTax};
 const unknown=calculateEstimate({...base,assemblies:assembly([costLine('missing',{unitCost:null,priceProvenance:{kind:'unresolved',reference:'',asOf:null}})]),taxPolicy:{status:'unresolved',ratePercent:null,reason:''}},source);assert.equal(unknown.costCents,null);assert.equal(unknown.totalCents,null);assert.ok(unknown.unresolved.length>=2);
 assert.deepEqual(calculateEstimate({...base,assemblies:assembly([costLine('verified',{quantityBasis:'inspection_verified',measurementIndex:0})])},source).unresolved,[]);
 for(const patch of [{quantity:'1e3'},{quantity:'-1'},{quantity:10},{quantity:'0.1234567'},{unit:'feet?'},{wastePercent:'100.01'},{unitCost:'NaN'},{quantityBasis:'inspection_verified',measurementIndex:0,quantity:'11'},{unit:'count',quantity:'1.5'}])assert.throws(()=>calculateEstimate({...base,assemblies:assembly([costLine('bad',patch)])},source));
 assert.throws(()=>calculateEstimate({...base,discount:'2000'},source));
 assert.throws(()=>calculateEstimate({...base,assemblies:assembly([costLine('same'),costLine('same')])},source));
 assert.throws(()=>calculateEstimate({...base,taxPolicy:{status:'not_applicable',ratePercent:null,reason:'Fixture'}},source));
});
