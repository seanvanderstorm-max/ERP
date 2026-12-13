import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {workspaceSearch,workspaceSearchOpen} from '../src/search/service.js';
test('P9HC approved estimate can be found by job and title and opened at its approved edition',async()=>{
 const db=await setupDatabase();try{const f=await billingFixture(db),p=await workspaceSearch(db.pool,f.writer,{kind:'estimates',query:f.job.number});
 assert.equal(p.items.length,1);const r=p.items[0]!,d=await workspaceSearchOpen(db.pool,f.writer,'estimates',r.id);
 assert.equal(d.facts.Job,f.job.number);assert.equal(d.facts['Approved edition'],d.revision);assert.ok((await workspaceSearch(db.pool,f.writer,{kind:'estimates',query:d.name})).items.some(x=>x.id===d.id));
 }finally{await db.close();}
});