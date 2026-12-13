import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indexCollectionVersions} from '../src/claim-collections/manifest.js';

test('version index preserves every ordered history and uniquely resolves retained versions',()=>{
 const versions=Array.from({length:6600},(_,i)=>({id:`version-${i}`,record_id:`record-${Math.floor(i/3)}`,number:i%3+1}));
 const original=versions.slice(),index=indexCollectionVersions(versions);
 assert.equal(index.byRecord.size,2200);assert.equal(index.byId.size,6600);
 for(let i=0;i<2200;i++){
  const history=index.byRecord.get(`record-${i}`);
  assert.deepEqual(history?.map(v=>v.number),[1,2,3]);
  for(let n=0;n<3;n++)assert.equal(index.byId.get(`version-${3*i+n}`),history?.[n]);
 }
 assert.deepEqual(versions,original,'manifest output order must not change');
});

test('duplicate version identifiers fail closed instead of overwriting retained history',()=>{
 const versions=[{id:'duplicate',record_id:'a'},{id:'duplicate',record_id:'b'}];
 assert.throws(()=>indexCollectionVersions(versions),{code:'COLLECTION_OBSERVATION_INTEGRITY'});
});
