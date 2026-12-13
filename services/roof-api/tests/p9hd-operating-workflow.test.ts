import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {workspaceSearch,workspaceSearchOpen} from '../src/search/service.js';
test('P9HD retained signature reference reopens accepted terms after conversion',async()=>{
 const db=await setupDatabase();try{const f=await billingFixture(db),p=await workspaceSearch(db.pool,f.writer,{kind:'contracts',query:f.execution.providerReference});
 assert.equal(p.items.length,1);const r=p.items[0]!,d=await workspaceSearchOpen(db.pool,f.writer,'contracts',r.id);assert.equal(d.facts.Job,f.job.number);assert.equal(d.facts['Signature status'],'Practice signature');assert.ok(d.facts['Included scope']);assert.ok(d.facts['Payment terms']);
 }finally{await db.close();}
});