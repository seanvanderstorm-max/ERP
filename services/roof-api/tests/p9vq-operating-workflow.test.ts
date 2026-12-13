import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VQ Target history \u00b7 Time to verify received materials", async () => {
  await checkTargetHistory("receipt-in-review-to-accepted", "in_review", "accepted");
});
