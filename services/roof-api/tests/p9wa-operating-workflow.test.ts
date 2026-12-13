import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WA Target history \u00b7 Time to approve a crew plan", async () => {
  await checkTargetHistory("plan-in-review-to-approved", "in_review", "approved");
});
