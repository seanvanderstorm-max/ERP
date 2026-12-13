import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {returnCreditFixture} from './helpers/return-credit-fixture.js';
import {returnCredits,matchReturnCredit} from '../src/purchasing/return-credits.js';
test('P9FS acknowledged return pins an accepted supplier credit once under concurrent review',async()=>{
 const db=await setupDatabase();
 try{
   const {f,credit,created}=await returnCreditFixture(db),list=await returnCredits(db.pool,f.reviewer,created.id);
   const item=list.records.find(r=>r.id===credit.id)!;assert.equal(item.used,false);
   const input={caseVersionId:list.caseVersionId,creditId:item.id,creditVersionId:item.versionId};
   await assert.rejects(matchReturnCredit(db.pool,f.reviewer,created.id,{...input,creditVersionId:created.id}),{code:'STALE_SOURCE'});
   const saves=await Promise.all([1,2].map(()=>matchReturnCredit(db.pool,f.reviewer,created.id,input)));
   assert.deepEqual(saves.map(r=>r.replayed).sort(),[false,true]);const after=await returnCredits(db.pool,f.reviewer,created.id);assert.equal(after.links.length,1);assert.equal(after.records[0]!.used,true);
 }finally{await db.close();}
});
