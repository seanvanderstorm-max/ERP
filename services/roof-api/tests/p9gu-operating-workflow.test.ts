import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-conversations.js';
test('P9GU Record what was discussed in a renewal conversation',async()=>{const f=await scenario();try{
 const r=await f.report('conversations','2025-12-01');assert.equal(r.total,1);assert.equal((await f.report('expirations','2025-12-01')).total,1);
 assert.match(r.items[0].label,/Customer reviewing/);await f.save('renewal_conversation',f.note.values,400);
}finally{await f.close();}});