import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-uncoveredquotes.js';
test('P9GW Trace the customer quote for uncovered service back to the coverage decision',async()=>{const f=await scenario();try{
 const r=await f.report('uncoveredquotes','2025-12-01');assert.equal(r.items[0].label,'SRV-019 · Accepted · Coverage Denied');
 assert.equal((await f.report('uncoveredquotes','2025-06-02')).items[0].label,'SRV-019 · Issued · Coverage Denied');await f.save('uncovered_quote_acceptance',f.accepted.values,400);
}finally{await f.close();}});