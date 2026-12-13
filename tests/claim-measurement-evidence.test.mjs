import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {matchesMeasurementDetail,validMeasurementPage} from '../src/lib/claim-measurement-evidence.mjs';

test('the scope line preserves the selected reviewed version and digest independently from the worksheet amount',()=>{
  const pin={takeoffId:'00000000-0000-4000-8000-000000000001',versionId:'00000000-0000-4000-8000-000000000002',revision:3,sha256:'a'.repeat(64)};
  const option={...pin,title:'Original roof inspection'};
  const line={code:'RIDGE',description:'Cap',amount:'64.10'};
  const result=carrierEstimateLines([{...line,measurementEvidence:option}]);
  assert.deepEqual(result.lines[0].measurementEvidence,pin);
  assert.equal(result.subtotalCents,'6410');
  assert.equal(Object.hasOwn(carrierEstimateLines([line]).lines[0],'measurementEvidence'),false);
  for(const change of [{revision:0},{sha256:'abc'},{versionId:null}]){
    assert.throws(()=>carrierEstimateLines([{...line,measurementEvidence:{...pin,...change}}]));
    assert.equal(validMeasurementPage({records:[{...option,...change}],nextCursor:null}),false);
  }
  assert.ok(validMeasurementPage({records:[option],nextCursor:pin.versionId}));
  assert.ok(validMeasurementPage({records:[],nextCursor:null}));
  assert.equal(validMeasurementPage({records:[],nextCursor:pin.versionId}),false);
  assert.equal(validMeasurementPage({records:[option,option],nextCursor:null}),false);
  const detail={...option,quantities:[{key:'A',label:'Area',baseQuantity:'1000',quantityWithWaste:'1100',unit:'sqft'}]};
  assert.ok(matchesMeasurementDetail(detail,pin));
  for(const change of [{takeoffId:pin.versionId},{versionId:pin.takeoffId},{revision:4},{sha256:'b'.repeat(64)},{quantities:[{...detail.quantities[0],unit:''}]}])
    assert.equal(matchesMeasurementDetail({...detail,...change},pin),false);
});
