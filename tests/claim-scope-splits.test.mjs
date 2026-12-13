import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitAmounts,validSplitReport} from '../src/lib/claim-scope-splits.mjs';

test('one carrier can fund several unique contractor lines up to remaining exact-cent capacities',()=>{
  const entry=(key,usedCents,remainingCents)=>({key,line:{code:key,description:key,amountCents:String(BigInt(usedCents)+BigInt(remainingCents))},usedCents,remainingCents});
  const carrier=entry('C','200','1000'),a=entry('A','0','600'),b=entry('B','100','900');
  const rows=[{contractorKey:'A',carrierAmount:'4.00',contractorAmount:'6'},{contractorKey:'B',carrierAmount:'6',contractorAmount:'8.99'}];
  assert.deepEqual(splitAmounts(carrier,[a,b],rows),{remainingCents:'0',allocations:[
    {contractorKey:'A',carrierCents:'400',contractorCents:'600'},{contractorKey:'B',carrierCents:'600',contractorCents:'899'}]});
  assert.match(splitAmounts(carrier,[a,b],[rows[0],{...rows[1],carrierAmount:'6.01'}]).error,/Carrier portions/);
  assert.match(splitAmounts(carrier,[a,b],[rows[0],{...rows[1],contractorAmount:'9.01'}]).error,/Contractor portion/);
  assert.match(splitAmounts(carrier,[a,b],[rows[0],rows[0]]).error,/once/);
  const ref={revision:1,sha256:'1'.repeat(64),sourceReference:'Estimate'};
  const report={revision:0,sha256:null,carrier:ref,contractor:ref,carrierCandidates:[carrier],contractorCandidates:[a,b],splits:[]};
  assert.ok(validSplitReport(report));assert.equal(validSplitReport({...report,carrierCandidates:[{...carrier,usedCents:'201'}]}),false);
});
