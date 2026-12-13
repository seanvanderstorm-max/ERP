import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-inspections.js';
test('P9GR Review warranty inspections due from the saved coverage and inspection interval',async()=>{const f=await scenario();try{
 assert.equal((await f.report('inspections','2025-10-30')).total,0);const r=await f.report('inspections','2025-12-01');
 assert.equal(r.items[0].date,'2025-10-31');assert.match(r.items[0].source,/appendix C/);
}finally{await f.close();}});