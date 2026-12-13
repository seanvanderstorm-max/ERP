import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KF Time to verify received materials", async () => {
  await checkBaseline("receipt-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to verify received materials"});
});
