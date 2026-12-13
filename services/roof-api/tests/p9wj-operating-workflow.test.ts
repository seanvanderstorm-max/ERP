import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WJ Target history \u00b7 Time to verify installed progress", async () => {
  await checkTargetHistory("progress-in-review-to-accepted", "in_review", "accepted");
});
