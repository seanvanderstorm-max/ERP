import test from 'node:test';
import assert from 'node:assert/strict';
import {displayRate,openingHold,previewRelease,readRate,retainageAmounts,signedDollars,validRecordedRelease,validRecordedRetainage} from '../src/lib/progress-retainage.mjs';

const rates={installedBps:1000,storedBps:500};
const delivered={previousInstalledCents:'0',previousStoredCents:'0',installedCents:'10000',storedCents:'30000',currentCents:'40000',toDateCents:'40000'};
const installed={previousInstalledCents:'10000',previousStoredCents:'30000',installedCents:'42500',storedCents:'0',currentCents:'2500',toDateCents:'42500'};

test('explicit zero and two decimal percentage rates round trip, blank rates stay unset',()=>{
  for(const n of [0,1,10,100,543,3010,9999,10000])assert.equal(readRate(displayRate(n)),n);
  for(const bad of ['',null,'1.001','100.01','-0.1','10%','3e2'])assert.equal(readRate(bad),null);
});
test('installation uses separate cumulative rates and offsets opening storage retainage',()=>{
  const a=retainageAmounts(delivered,rates,null);
  assert.deepEqual([a.installedHeldCents,a.storedHeldCents,a.totalHeldCents,a.currentNetCents],['1000','1500','2500','37500']);
  const b=retainageAmounts(installed,rates,a);
  assert.deepEqual([b.installedHeldCents,b.storedHeldCents,b.changeHeldCents,b.currentNetCents,b.netToDateCents],['4250','0','1750','750','38250']);
  assert.equal(validRecordedRetainage(installed,{...b,acknowledgedPriorBalance:false}),true);
  assert.equal(validRecordedRetainage(installed,{...b,changeHeldCents:'1751',acknowledgedPriorBalance:false}),false);
});
test('initial adoption calculates the opening hold and renders a negative application net',()=>{
  assert.equal(openingHold(installed,rates),2500n);
  const result=retainageAmounts(installed,rates,null);
  assert.equal(result.currentNetCents,'-1750');
  assert.equal(signedDollars(result.currentNetCents),'−$17.50');
  assert.equal(validRecordedRetainage(installed,{...result,acknowledgedPriorBalance:true}),true);
  assert.equal(validRecordedRetainage(installed,{...result,acknowledgedPriorBalance:false}),false);
});
test('different rates round each cumulative category half up and preserve very large cent values',()=>{
  const t={previousInstalledCents:'0',previousStoredCents:'0',installedCents:'9007199254740995',storedCents:'5',currentCents:'9007199254741000',toDateCents:'9007199254741000'};
  const r=retainageAmounts(t,{installedBps:1000,storedBps:1500},null);
  assert.equal(r.installedHeldCents,'900719925474100');assert.equal(r.storedHeldCents,'1');
  assert.equal(r.totalHeldCents,'900719925474101');
});
test('a common rate preserves a one-cent hold through a transfer between two five-cent balances',()=>{
  const terms={installedBps:1000,storedBps:1000};
  const values={previousInstalledCents:'0',previousStoredCents:'0',installedCents:'5',storedCents:'5',currentCents:'10',toDateCents:'10'};
  const prior=retainageAmounts(values,terms,null);
  assert.deepEqual([prior.installedHeldCents,prior.storedHeldCents,prior.totalHeldCents],['1','0','1']);
  const next={previousInstalledCents:'5',previousStoredCents:'5',installedCents:'10',storedCents:'0',currentCents:'0',toDateCents:'10'};
  const r=retainageAmounts(next,terms,prior);
  assert.equal(openingHold(next,terms),1n);
  assert.deepEqual([r.changeHeldCents,r.currentNetCents,r.totalHeldCents],['0','0','1']);
  assert.equal(validRecordedRetainage(next,{...r,acknowledgedPriorBalance:false}),true);
});

test('release preview accepts a partial or final cent amount and rejects excess or malformed input',()=>{
  assert.deepEqual(previewRelease('0.01','100'),{amountCents:'1',remainingCents:'99'});
  assert.deepEqual(previewRelease('1.00','100'),{amountCents:'100',remainingCents:'0'});
  for(const bad of ['0','1.01','1.001','-0.10','1e0','',' 1'])assert.equal(previewRelease(bad,'100'),null);
});

test('a partial release then a final release preserves the formula hold and applied work',()=>{
  const totals={installedCents:'10000',previousInstalledCents:'10000',previousStoredCents:'0',storedCents:'0',storedInstalledCents:'0',
    remainingCents:'0',currentCents:'0',toDateCents:'10000'};
  const partial={...rates,acknowledgedPriorBalance:false,previousInstalledHeldCents:'1000',previousStoredHeldCents:'0',installedHeldCents:'600',
    storedHeldCents:'0',totalHeldCents:'600',changeHeldCents:'-400',currentNetCents:'400',netToDateCents:'9400'};
  const r={amountCents:'400',condition:'First inspection complete',authorityReference:'Signed approval 540',formulaHeldCents:'1000',previousReleasedCents:'0',releasedToDateCents:'400'};
  assert.equal(validRecordedRelease(totals,partial,r),true);
  const final={...partial,previousInstalledHeldCents:'600',installedHeldCents:'0',totalHeldCents:'0',changeHeldCents:'-600',currentNetCents:'600',netToDateCents:'10000'};
  const last={...r,amountCents:'600',previousReleasedCents:'400',releasedToDateCents:'1000'};
  assert.equal(validRecordedRelease(totals,final,last),true);
  assert.equal(validRecordedRelease(totals,final,{...last,previousReleasedCents:'0'}),false);
  assert.equal(validRecordedRelease(totals,{...final,currentNetCents:'1000'},last),false);
  assert.equal(validRecordedRelease(totals,final,{...last,authorityReference:'  '}),false);
  assert.equal(validRecordedRelease({...totals,storedCents:'100'},final,last),false);
});

test('mid-job release preserves one cent outstanding and offsets the installed share first',()=>{
  assert.equal(previewRelease('2','200','199'),null);
  assert.deepEqual(previewRelease('1.99','200','199'),{amountCents:'199',remainingCents:'1'});
  const totals={previousInstalledCents:'1000',installedCents:'1000',storedCents:'2000',previousStoredCents:'2000',
    toDateCents:'3000',currentCents:'0',remainingCents:'1000',storedInstalledCents:'0'};
  const release={amountCents:'150',condition:'Deck certified',authorityReference:'Approval 2',previousReleasedCents:'0',releasedToDateCents:'150',formulaHeldCents:'200'};
  const held={...rates,acknowledgedPriorBalance:false,previousInstalledHeldCents:'100',previousStoredHeldCents:'100',
    installedHeldCents:'0',storedHeldCents:'50',totalHeldCents:'50',changeHeldCents:'-150',currentNetCents:'150',netToDateCents:'2950',releasedToDateCents:'150'};
  assert.equal(validRecordedRelease(totals,held,release),true);
  assert.equal(validRecordedRelease(totals,{...held,releasedToDateCents:'149'},release),false);
  const later={previousInstalledCents:'1000',previousStoredCents:'2000',installedCents:'3100',storedCents:'0',toDateCents:'3100',currentCents:'100'};
  const next=retainageAmounts(later,rates,held);
  assert.deepEqual([next.installedHeldCents,next.storedHeldCents,next.changeHeldCents,next.currentNetCents],['160','0','110','-10']);
  assert.equal(validRecordedRetainage(later,{...next,acknowledgedPriorBalance:false}),true);
});

test('credit survives a fall below the released amount and offsets later earnings',()=>{
  const terms={installedBps:0,storedBps:1000};
  const transfer={previousInstalledCents:'0',previousStoredCents:'1000',installedCents:'1000',storedCents:'0',currentCents:'0',toDateCents:'1000'};
  const prior={installedHeldCents:'0',storedHeldCents:'30',releasedToDateCents:'70'};
  const carried=retainageAmounts(transfer,terms,prior);
  assert.deepEqual([carried.totalHeldCents,carried.currentNetCents,carried.releasedToDateCents],['0','30','70']);
  const newDelivery={previousInstalledCents:'1000',previousStoredCents:'0',installedCents:'1000',storedCents:'1000',currentCents:'1000',toDateCents:'2000'};
  const next=retainageAmounts(newDelivery,terms,carried);
  assert.equal(next.storedHeldCents,'30');
  assert.equal(next.currentNetCents,'970');
  assert.equal(validRecordedRetainage(newDelivery,{...next,acknowledgedPriorBalance:false}),true);
});
