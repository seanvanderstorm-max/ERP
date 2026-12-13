import test from 'node:test';
import assert from 'node:assert/strict';
import {validPackageDiscrepancies} from '../src/lib/supplement-discrepancies.mjs';

const sha='a'.repeat(64),pin=(id,revision)=>({id,revision,sha256:sha});
const link=pin('link',1),worksheet=pin('worksheet',2),edition=pin('edition',4);
const source={...pin('source',1),sourceReference:'Adjuster estimate',estimateDate:'2026-11-15'};
const report={coverage:{activeLines:[{code:'RF',linkId:'link',linkRevision:1,worksheetRevision:2,worksheetSha256:sha,amountCents:'7500'}]}};
const base={code:'RF',description:'Ridge',amountCents:'0',scopeStatus:'excluded',scopeReason:'Outside original scope',sourceLocator:'Sheet 2'};
const line={code:'RF',carrier:base,contractor:{...base,amountCents:'7500',measuredQuantity:'4',measuredUnit:'SQ'},differenceCents:'7500',
  disposition:'pursue_supplement',note:'Verified roof section.'};
const item={key:'RF',link,worksheet,carrierSource:source,contractorSource:{...source,id:'cs'},line,reviewReasons:['amount','measured_quantity']};
const data={sourceSha256:sha,financialEffect:'none',edition:null,items:[item]};

test('corroborates the selected positive worksheet line and source references against the package digest',()=>{
  assert.equal(validPackageDiscrepancies(data,report,sha,null),true);
  assert.equal(validPackageDiscrepancies({...data,edition},report,sha,edition),true);
  for(const bad of [{...data,edition},{...data,items:[]},{...data,sourceSha256:'b'.repeat(64)},
    {...data,items:[{...item,worksheet:{...worksheet,revision:3}}]},
    {...data,items:[{...item,reviewReasons:['amount']}]},{...data,items:[{...item,link:{...link,id:'other'}}]}])
    assert.equal(validPackageDiscrepancies(bad,report,sha,null),false);
});
test('a current reversal leaves the saved package edition independently verifiable',()=>{
  const reversed={coverage:{activeLines:[]}};
  assert.equal(validPackageDiscrepancies({...data,items:[]},reversed,sha,null),true);
  assert.equal(validPackageDiscrepancies(data,reversed,sha,null),false);
  assert.equal(validPackageDiscrepancies({...data,edition},report,sha,{...edition,revision:5}),false);
});
