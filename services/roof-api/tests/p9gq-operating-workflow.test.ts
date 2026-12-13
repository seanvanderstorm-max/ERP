import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-classification.js';
test('P9GQ Separate confirmed callbacks from separately authorized service',async()=>{const f=await scenario();try{
 const r=await f.report('classification','2025-12-01');assert.equal(r.total,2);assert.match(r.items[0].label,/New paid service/);assert.match(r.items[1].label,/Callback/);
 const old=await f.report('classification','2025-01-02');assert.equal(old.total,1);
 await f.save('service_classification',f.choice,400);
}finally{await f.close();}});