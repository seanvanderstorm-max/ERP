import test from 'node:test';
import assert from 'node:assert/strict';
import {payableCommand,payableDraft,payableSourcesPath,validPayableComparison,validPayableGroup} from '../src/lib/wip-subcontract-retainage-comparison.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',h='d'.repeat(64);
const d={...payableDraft(),sourceSystem:'QuickBooks',accountReference:'Dallas AP',vendor:'Apex',agreementReference:'SUB-12',documentKey:'QB-85',reference:'INV-85',lineReference:'01',sourceDate:day,gross:'55000',amount:'5500',description:'Wall framing payable',evidence:{kind:'external_reference',reference:'Payables statement',sha256:h}};
const cmd=payableCommand(null,d,day);
const {action,expectedRevision,expectedSha256,evidence,reason,...fields}=cmd;
const s={...fields,id:id(6),sourceId:id(5),revision:2,sha256:h,jobId:job.id,branchId:job.branchId,customerId:job.customerId,sourceKind:'external_subcontract_retainage',bookStatus:'externally_recorded',economicKey:h,apiPath:payableSourcesPath(job)+'/'+id(5)+'/revisions/2'};
test('reported releases diminish retained funds without creating new cost or additional gross payable',()=>{
  const balance={heldCents:'550000',releasedCents:'200000',remainingHeldCents:'350000',incrementalCostCents:'0'},row={key:h,source:s,reports:[s],status:'available',balance,originalKey:null,reason:null};
  assert.ok(validPayableGroup(row,job,day));assert.ok(validPayableGroup({...row,balance:null},job,day));
  const result={jobId:job.id,cutoff:day,scope:{external:'available'},complete:true,totals:{...balance,grossPayableCents:'5500000'},financialEffect:'none'};
  assert.ok(validPayableComparison(result,job,day));assert.equal(validPayableComparison({...result,totals:{...result.totals,incrementalCostCents:'200000'}},job,day),false);
  assert.equal(validPayableComparison({...result,totals:{...result.totals,remainingHeldCents:'550000'}},job,day),false);
  assert.ok(validPayableComparison({...result,complete:false,totals:null},job,day));assert.equal(validPayableComparison({...result,complete:false},job,day),false);
});
test('a release retains its verified original edition and has no gross payable of its own',()=>{
  const original={sourceId:s.sourceId,revision:s.revision,sha256:s.sha256};
  const release=payableCommand(null,{...d,kind:'release',amount:'2000',original},day);
  assert.deepEqual(release.original,original);assert.equal(release.grossPayableCents,null);assert.equal(release.amountCents,'200000');
  assert.throws(()=>payableCommand(null,{...d,kind:'release',original:null},day));assert.throws(()=>payableCommand(null,{...d,amount:'60000'},day));assert.throws(()=>payableCommand(null,{...d,amount:'0'},day));
});
