import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XF Target history \u00b7 Time to approve a cost change", async () => {
  await checkTargetHistory("change-in-review-to-accepted", "in_review", "accepted");
});
