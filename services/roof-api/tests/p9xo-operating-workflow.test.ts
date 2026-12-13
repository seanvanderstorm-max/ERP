import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XO Target history \u00b7 Time to approve a supplier invoice match", async () => {
  await checkTargetHistory("match-in-review-to-accepted", "in_review", "accepted");
});
