import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KK Time to approve a discrepancy remedy", async () => {
  await checkBaseline("case-in-review-to-accepted", {"from": "in_review", "to": "accepted", "title": "Time to approve a discrepancy remedy"});
});
