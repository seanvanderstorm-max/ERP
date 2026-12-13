import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffByteHash} from '../src/lib/claim-handoff.mjs';
import {checkedCustomerEditionFile,validCustomerEditionPage} from '../src/lib/customer-amendment-editions.mjs';
const sha='a'.repeat(64),b='b'.repeat(64),approval={id:'review',revision:5,sha256:b};
const e={id:'edition',amendmentId:'amendment',revision:2,sha256:sha,pricedRevision:4,pricedSha256:sha,approvalRevision:5,approvalSha256:b,
  contentSha256:b,byteLength:10,filename:'amendment-2.html',mediaType:'text/html',actor:'office',createdAt:'2026-11-21T12:30:00Z'};
test('edition evidence and pagination still verify after the current approval has changed',()=>{
  const page={revision:2,sha256:sha,approval,items:[e],nextBeforeRevision:2};
  assert.equal(validCustomerEditionPage(page,'amendment'),true);
  assert.equal(validCustomerEditionPage({...page,approval:null},'amendment'),true);
  for(const patch of [{pricedRevision:2},{amendmentId:'other'},{contentSha256:'bad'},{filename:'../other.html'}])
    assert.equal(validCustomerEditionPage({...page,items:[{...e,...patch}]},'amendment'),false);
  assert.equal(validCustomerEditionPage({...page,items:[{...e,id:'older',revision:1}],nextBeforeRevision:null},'amendment',2),true);
});
test('downloads require exact persisted bytes, including multibyte text and same-length substitutions',async()=>{
  const blob=new Blob(['<p>José</p>']),hash=await handoffByteHash(await blob.arrayBuffer()),record={...e,byteLength:blob.size,contentSha256:hash};
  assert.equal(await checkedCustomerEditionFile(record,blob),blob);
  await assert.rejects(checkedCustomerEditionFile(record,new Blob(['<p>René</p>'])));
  await assert.rejects(checkedCustomerEditionFile({...record,byteLength:record.byteLength-1},blob));
});
