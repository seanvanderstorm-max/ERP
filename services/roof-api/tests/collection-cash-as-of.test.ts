import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import type {V} from '../src/claims/amendment-base.js';
import {collectionCashAt,receiptRollup} from '../src/claim-collections/collection-cash-as-of.js';
import {withScope} from '../src/db/scope.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

const observation={sourceSystem:'QuickBooks',accountReference:'Operating ledger',invoiceReference:'INV-7',
  invoiceDate:'2020-01-01',invoiceCents:'40000',receiptReference:'REC-5',receiptTrace:'BANK-77',receiptDate:'2020-02-01',
  receiptCents:'17500',payerRole:'homeowner',payerName:'J. Example',applicationReference:'APP-1',applicationDate:'2020-02-03',appliedCents:'9000'};
function event(r:{statusCode:number;body:string;json:()=>V}):V{assert.equal(r.statusCode,201,r.body);return r.json().event;}
const head=(e:V)=>({expectedRevision:e.revision,expectedSha256:e.sha256});

test('a real ledger receipt appears on the Chicago day of independent verification and persists at that cutoff after a later correction',async t=>{
  const f=await manualClaimFixture({collections:true,collectionReviewer:true,lossDate:'2020-01-01'});
  try{
    const X='/collection-applications/external',when=(date:string)=>new Date(date+'Z').valueOf();
    const report=(day:string,ctx=f.writer)=>withScope(f.db.pool,ctx,c=>collectionCashAt(c,ctx,f.job,day),true);
    t.mock.timers.enable({apis:['Date'],now:when('2025-06-01T17:00:00')});
    const source=event(await f.post(X,{action:'record',...observation,evidence:{kind:'external_reference',reference:'Statement and payment entry',sha256:null}}));
    t.mock.timers.setTime(when('2025-06-03T02:00:00')); // Still June 2 in the Texas office.
    const reviewed=event(await f.post(X+'/'+source.id,{action:'verify',...head(source),reason:'Compared with the accounting register'},randomUUID(),'reviewer'));
    assert.equal((await report('2025-06-01')).recordedReceiptCents,'0');
    const historical=await report('2025-06-02');
    assert.deepEqual([historical.recordedReceiptCents,historical.externallyAppliedToJobCents,historical.nativePreparationReceiptCents,historical.matchedApplicationCents],
      ['17500','9000','0','0']);
    assert.equal(historical.receipts[0]!.applications[0].source.reviewSha256,reviewed.sha256);
    t.mock.timers.setTime(when('2025-06-03T15:00:00'));
    event(await f.post(X+'/'+source.id,{action:'void',...head(reviewed),reason:'Ledger corrected the payment reference'}));
    assert.equal((await report('2025-06-03')).recordedReceiptCents,'0');
    assert.deepEqual(await report('2025-06-02'),historical);
    await assert.rejects(report('2025-06-02',{...f.writer,grants:f.writer.grants.filter(g=>g!=='billing:read')}),{status:403});
  }finally{t.mock.timers.reset();await f.close();}
});

test('split invoice applications retain one face and a native mirror adds zero cash; ambiguous aliases remain traceable',()=>{
  const external={...observation,source:{kind:'external',sourceId:'1'}};
  const second={...external,source:{kind:'external',sourceId:'2'},receiptReference:'Receipt alias',invoiceReference:'INV-8',appliedCents:'3500',applicationReference:'APP-2'};
  const native={...external,source:{kind:'roofus',receiptId:'native-1'},sourceSystem:'RoofUs',receiptTrace:'ＢＡＮＫ-77'};
  const result=receiptRollup([external,second,native]);
  assert.deepEqual([result.receipts.length,result.recordedReceiptCents,result.externallyAppliedToJobCents,result.nativePreparationReceiptCents,result.nativeOnlyAppliedToJobCents],
    [1,'17500','12500','0','0']);
  assert.equal(result.receipts[0]!.applications.length,3);
  const conflict=receiptRollup([external,{...native,appliedCents:'9100'}]);
  assert.equal(conflict.receipts[0]!.status,'needs_reconciliation');assert.equal(conflict.receipts[0]!.receiptCents,null);
  assert.equal(conflict.receipts[0]!.appliedToJobCents,null);assert.equal(conflict.recordedReceiptCents,'0');
  assert.equal(conflict.exceptions.length,1);assert.equal(conflict.receipts[0]!.applications.length,2);
});
