import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {analysisFixture} from './helpers/job-analysis.js';
test('P9HJ source trace ties accepted changes to the exact estimate edition',async()=>{
 const db=await setupDatabase();try{const f=await analysisFixture(db),r=await f.read();
 assert.equal(r!.trace!.changes[0]!.id,f.change.id);assert.equal(r!.trace!.changeCents,'2000');
 assert.equal(BigInt(r!.budgetCents!),BigInt(r!.trace!.originalCents)+2000n);assert.equal(r!.varianceCents,null);
 assert.equal((await f.read(f.job.id,'2001-01-01'))!.trace,null);
 }finally{await db.close();}
});