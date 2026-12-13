import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-firstvisit.js';
test('P9GX Measure first-visit resolution after the callback observation period',async()=>{const f=await scenario();try{
 assert.equal((await f.report('firstvisit','2025-12-01')).items[0].label,'1 of 2 first visits resolved');
 assert.equal((await f.report('firstvisit','2025-08-12')).items[0].label,'0 of 1 first visits resolved');
 assert.match((await f.report('firstvisit','2025-08-12')).items[0].source,/1 still in window/);
}finally{await f.close();}});