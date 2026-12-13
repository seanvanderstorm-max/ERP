import test from 'node:test';
import assert from 'node:assert/strict';
import {validScopeComparison,quantityDifferenceLabel,displayQuantityComparison,mixedRoofArea} from '../src/lib/scope-comparison.mjs';

const claim={id:'a',jobId:'b',branchId:'c'},source={revision:1,sourceReference:'TEST',estimateDate:'2026-01-02',sha256:'a'.repeat(64)};
const base={claimId:'a',jobId:'b',branchId:'c',claimSha256:'b'.repeat(64),financialEffect:'none'};
const line=(code,amountCents)=>({code,amountCents,description:code});

test('explicit area conversion preserves source units and distinguishes missing data from incompatible units',()=>{
  const pair=(a,au,b,bu)=>({carrier:{quantity:a,unit:au},contractor:{quantity:b,unit:bu},quantityVariance:null});
  for(const [row,label] of [[pair('0.125','SQ','12.501','SF'),'+0.001 SF'],[pair('300.001','SF','3','SQ'),'−0.001 SF'],
    [pair('2','SQ','200','SF'),'0 SF'],[pair('999999999.999','SQ','0.001','SF'),'−99999999999.899 SF']]){
    const original=structuredClone(row);
    assert.ok(mixedRoofArea(row));
    assert.equal(displayQuantityComparison(row,false),'Conversion available');
    assert.equal(displayQuantityComparison(row,true),label);
    assert.deepEqual(row,original);
  }
  assert.equal(displayQuantityComparison(pair('3','LF','3','SF'),true),'Incompatible units');
  assert.equal(displayQuantityComparison({carrier:null,contractor:{quantity:'3',unit:'SQ'}},true),'Missing measurement');
  assert.equal(displayQuantityComparison({quantityVariance:{quantity:'2',unit:'SQ'}},true),'+2 SQ');
});

test('same-unit quantity differences are signed, exact and independent of dollars',()=>{
  const comparison={...base,carrier:source,contractor:source,carrierSubtotalCents:'10',contractorSubtotalCents:'10',differenceCents:'0'};
  const measured=quantity=>({...line('A','10'),quantity,unit:'SQ'});
  for(const [a,b,quantity,label] of [['18','20','2','+2 SQ'],['20','18','-2','−2 SQ'],['18','18','0','0 SQ'],
    ['999999999.999','999999999.998','-0.001','−0.001 SQ']]){
    const row={code:'A',status:'matched',carrier:measured(a),contractor:measured(b),differenceCents:'0',quantityVariance:{quantity,unit:'SQ'}};
    assert.ok(validScopeComparison({...comparison,lines:[row]},claim));
    assert.equal(quantityDifferenceLabel(row.quantityVariance),label);
    for(const invalid of [null,{quantity:'3',unit:'SQ'},{quantity,unit:'SF'}])
      assert.equal(validScopeComparison({...comparison,lines:[{...row,quantityVariance:invalid}]},claim),false);
  }
  assert.equal(quantityDifferenceLabel(null),'—');
});

test('a missing estimate keeps its subtotal and the difference unknown',()=>{
  const r={...base,carrier:null,contractor:source,carrierSubtotalCents:null,contractorSubtotalCents:'0',lines:[],differenceCents:null};
  assert.equal(validScopeComparison(r,claim),true);
  assert.equal(validScopeComparison({...r,differenceCents:'0'},claim),false);
  assert.equal(validScopeComparison({...r,carrierSubtotalCents:'0'},claim),false);
});
test('comparison preserves source-only zero lines and signed contractor differences',()=>{
  const r={...base,carrier:source,contractor:source,carrierSubtotalCents:'3',contractorSubtotalCents:'1',differenceCents:'-2',
    lines:[
      {code:'A',status:'matched',carrier:line('A','2'),contractor:line('A','1'),differenceCents:'-1'},
      {code:'B',status:'contractor_only',carrier:null,contractor:line('B','0'),differenceCents:'0'},
      {code:'C',status:'carrier_only',carrier:line('C','1'),contractor:null,differenceCents:'-1'}
    ]};
  assert.equal(validScopeComparison(r,claim),true);
  assert.equal(validScopeComparison({...r,differenceCents:'2'},claim),false);
  assert.equal(validScopeComparison({...r,lines:[...r.lines,r.lines[1]]},claim),false);
});
