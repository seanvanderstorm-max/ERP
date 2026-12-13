import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VV Target history \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkTargetHistory("case-in-review-to-accepted", "in_review", "accepted");
});
