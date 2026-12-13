import {test} from 'node:test';
import assert from 'node:assert/strict';
import {certificateFixture} from './helpers/certification-fixture.js';

test('reviewed adjustments replace the certified total and preserve the prior decision',async()=>{
 const f=await certificateFixture();
 try{
  const original=await f.acceptCertificate();
  const adjust=async(cents:string)=>f.body('prepare',{...f.draft,reference:'ARCH-ADJUST-01',certifiedCents:cents,
   replacesSha256:original.sha256,adjustmentReason:'Architect issued a corrected valuation'});
  assert.equal((await f.post(f.path,await f.body('prepare',f.draft))).statusCode,409);
  assert.equal((await f.post(f.path,await adjust('5001'))).statusCode,400);
  const d=await f.save(f.path,await adjust('4600'));assert.equal(d.adjustmentCents,'600');
  assert.equal((await f.get(f.path)).effective.sha256,original.sha256);
  await f.save(f.path,await f.body('submit'));await f.save(f.path,await f.body('accept'),'reviewer');
  const view=await f.get(f.path);assert.equal(view.effective.certifiedCents,'4600');
  assert.equal(view.history.find((e:any)=>e.sha256===original.sha256).certifiedCents,'4000');
  await f.save(f.path,await f.body('prepare',{...f.draft,certifiedCents:'0',replacesSha256:view.effective.sha256,adjustmentReason:'Certificate withdrawn'}));
  await f.save(f.path,await f.body('submit'));await f.save(f.path,await f.body('accept'),'reviewer');
  assert.equal((await f.get(f.path)).effective.certifiedCents,'0');
 }finally{await f.close();}
});
