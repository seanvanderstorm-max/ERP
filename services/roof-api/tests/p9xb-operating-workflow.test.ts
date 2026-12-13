import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XB Target history \u00b7 Time to approve cost coding", async () => {
  await checkTargetHistory("allocation-in-review-to-accepted", "in_review", "accepted");
});
