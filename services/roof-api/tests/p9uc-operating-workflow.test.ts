import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UC Target history \u00b7 Time to approve a submitted estimate", async () => {
  await checkTargetHistory("estimate-in-review-to-approved", "in_review", "approved");
});
