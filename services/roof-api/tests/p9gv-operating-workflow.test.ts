import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-renewalcalls.js';
test('P9GV Schedule the next call on an undecided renewal',async()=>{const f=await scenario();try{
 const r=await f.report('renewalcalls','2025-12-01');assert.equal(r.items[0].date,'2025-12-03');assert.match(r.items[0].label,/Service coordinator/);
 await f.save('undecided_followup',{...f.call.values,scheduledOn:'2025-11-05',dueOn:'2025-12-10',reason:'Meeting moved'});
 assert.deepEqual((await f.report('renewalcalls','2025-12-01')).items.map((r:{date:string})=>r.date),['2025-12-10']);
}finally{await f.close();}});