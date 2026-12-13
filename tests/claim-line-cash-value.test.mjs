import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carrierEstimateLines} from '../src/lib/carrier-estimate-form.mjs';
import {lineCashValueCheck,validReportedCashCheck} from '../src/lib/claim-line-financial-facts.mjs';

test('check each source independently against stated ACV, including exact cents and missing depreciation',()=>{
  const draft={code:'RIDGE',description:'Cap',amount:'3',replacementCost:'100',actualCashValue:'79.99',
    recoverableAmount:'20',nonrecoverableAmount:'0'};
  const result=carrierEstimateLines([draft]);
  assert.equal(result.subtotalCents,'300');
  const carrier=result.lines[0],contractor={...carrier,statedAcvCents:'8001'};
  const one=lineCashValueCheck(carrier),two=lineCashValueCheck(contractor);
  assert.deepEqual(one,{status:'difference',differenceCents:'1',missing:[]});
  assert.equal(two.differenceCents,'-1');
  assert.equal(lineCashValueCheck({...carrier,statedAcvCents:'8000'}).status,'matches');
  const unknown={...carrier,nonrecoverableDepreciationCents:undefined};
  assert.deepEqual(lineCashValueCheck(unknown),{status:'unknown',differenceCents:null,missing:['nonrecoverableDepreciationCents']});
  assert.ok(validReportedCashCheck({carrier,contractor,cashValueCheck:{carrier:one,contractor:two}}));
  assert.equal(validReportedCashCheck({carrier,contractor,cashValueCheck:{carrier:two,contractor:one}}),false);
  assert.equal(validReportedCashCheck({carrier,contractor}),false);
  assert.ok(validReportedCashCheck({carrier:unknown,contractor:null,cashValueCheck:{carrier:lineCashValueCheck(unknown),contractor:null}}));
});
