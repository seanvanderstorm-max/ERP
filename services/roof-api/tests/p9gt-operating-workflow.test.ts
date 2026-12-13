import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-expirations.js';
test('P9GT Review expiring service agreements by renewal owner',async()=>{const f=await scenario();try{
 const r=await f.report('expirations','2025-12-01');assert.equal(r.items[0].date,'2025-12-31');assert.match(r.items[0].label,/Service coordinator/);
 const contact=await f.seed('P7GQ');await f.save('renewal_intent',{contact,decidedOn:'2025-11-10',outcome:'Declines renewal',representative:'Facilities lead',source:'Signed notice',response:'Property sold'});
 assert.equal((await f.report('expirations','2025-12-01')).total,0);
}finally{await f.close();}});