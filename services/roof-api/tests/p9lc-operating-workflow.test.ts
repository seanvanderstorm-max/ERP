import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LC Time to accept punch item evidence", async () => {
  await checkBaseline("punch-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to accept punch item evidence"});
});
