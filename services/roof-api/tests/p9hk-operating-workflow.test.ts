import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {analysisFixture} from './helpers/job-analysis.js';
import {materialAllowances} from '../src/job-costs/material-allowances.js';
test('P9HK Show material allowances remaining after authorized orders',async()=>{
 const db=await setupDatabase();try{const f=await analysisFixture(db),r=await f.read();
 const m=r!.trace!.materialAllowances;assert.ok(m.rows.some((x:any)=>BigInt(x.committedCents)>0n));for(const x of m.rows)assert.equal(BigInt(x.remainingCents),BigInt(x.budgetCents)-BigInt(x.committedCents));
 const cancelled=materialAllowances({budget:{versionId:'e'},calculation:{rows:[{category:'material',costCode:'r',currentBudgetCents:'100'}]},issues:[{history:[{occurredAt:'2025-02-01',snapshot:{state:'cancelled'}}]}]},'2025-02-01');assert.equal(cancelled.rows[0]!.remainingCents,'100');
 }finally{await db.close();}
});