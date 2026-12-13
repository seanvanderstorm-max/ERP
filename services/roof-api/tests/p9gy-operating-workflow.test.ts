import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-recurring.js';
test('P9GY Reconcile recurring inspection requirements with the service calendar',async()=>{const f=await scenario();try{
 const r=await f.report('recurring','2025-12-01');assert.deepEqual(r.items.map((v:{label:string})=>v.label),['Booked visit · Drain service','Missing booking · Drain service','Missing booking · Drain service']);
 assert.deepEqual(r.items.map((v:{date:string})=>v.date),['2025-05-01','2025-07-30','2025-10-28']);await f.save('visit_cadence',f.rule.values,400);
}finally{await f.close();}});