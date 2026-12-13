import test from 'node:test';
import assert from 'node:assert/strict';
import {leadResponseSummary} from '../src/lib/lead-response.mjs';

test('lead response separates absent or invalid observations from a measured zero',()=>{
 const start='2026-11-01T01:15:00-05:00',lead=end=>({createdAt:start,firstRecordedContactAt:end});
 assert.deepEqual(leadResponseSummary([]),{total:0,measured:0,missing:0,invalid:0,medianMinutes:null});
 assert.deepEqual(leadResponseSummary([lead(start),lead('2026-11-01T01:15:00-06:00'),lead(null),lead('invalid'),lead('2026-10-30T00:00:00Z')]),
   {total:5,measured:2,missing:1,invalid:2,medianMinutes:30});
 assert.equal(leadResponseSummary([lead(start)]).medianMinutes,0);
});
