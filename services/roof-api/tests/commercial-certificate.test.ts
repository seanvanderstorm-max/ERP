import {test} from 'node:test';
import assert from 'node:assert/strict';
import {certificateFixture} from './helpers/certification-fixture.js';

test('certifies an exact accepted application with independent review and replay protection',async()=>{
 const f=await certificateFixture();
 try{
  const {path,post,get,save,body,draft}=f;
  assert.equal((await get(f.list)).items[0].progressRevision,f.accepted.revision);
  assert.equal((await f.app.inject({url:path,headers:{authorization:'wrongBranch'}})).statusCode,404);
  assert.equal((await f.app.inject({url:path,headers:{authorization:'noGrant'}})).statusCode,403);
  assert.equal((await post(path,await body('prepare',{...draft,certifiedCents:'5001'}))).statusCode,400);
  const cmd=await body('prepare',draft);await save(path,cmd);
  assert.equal((await post(path,cmd)).statusCode,409);
  await save(path,await body('submit'));
  const approve=await body('accept');
  assert.equal((await post(path,approve)).statusCode,403);
  assert.equal((await post(path,approve,'reviewer','approve-exact')).statusCode,201);
  assert.equal((await post(path,approve,'reviewer','approve-exact')).json().replayed,true);
  const view=await get(path);assert.equal(view.effective.certifiedCents,'4000');assert.equal(view.history.length,3);
  assert.equal(view.effective.progressSha256,f.accepted.sha256);
 }finally{await f.close();}
});
