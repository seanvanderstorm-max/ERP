import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LU Time to approve a cost change", async () => {
  await checkBaseline("change-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to approve a cost change"});
});
