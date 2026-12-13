import assert from 'node:assert/strict';
import test from 'node:test';
import {positiveDollars,validHeldCheck} from '../src/lib/held-checks.mjs';
const claim={id:'c',jobId:'j',branchId:'b'},hash='a'.repeat(64);
const start={checkId:'1',claimId:'c',jobId:'j',branchId:'b',kind:'joint_check',action:'register',revision:1,sha256:hash,claimSha256:hash,
  checkDate:'2026-01-01',checkSourceReference:'Joint notice',checkReference:'CHECK1',holder:'Bank',faceCents:'2001',releasedCents:'0',
  remainingCents:'2001',release:null,status:'held',previousSha256:null};
test('cents stay exact and recording a held amount requires a positive value',()=>{
  assert.equal(positiveDollars('20.01'),'2001');assert.throws(()=>positiveDollars('0.00'));assert.throws(()=>positiveDollars('1.001'));
});
test('check releases retain the original face and validate partial and final outstanding amounts',()=>{
  assert.ok(validHeldCheck(start,claim));
  const partial={...start,action:'release',revision:2,previousSha256:hash,releasedCents:'1001',remainingCents:'1000',status:'partially_released',
    release:{releaseReference:'R',sourceReference:'Notice',releaseDate:'2026-02-01',amountCents:'1001'}};
  assert.ok(validHeldCheck(partial,claim));assert.equal(validHeldCheck({...partial,remainingCents:'999'},claim),false);
  assert.ok(validHeldCheck({...partial,revision:3,releasedCents:'2001',remainingCents:'0',status:'fully_released',release:{...partial.release,amountCents:'1000'}},claim));
  assert.equal(validHeldCheck({...partial,status:'fully_released'},claim),false);
});
