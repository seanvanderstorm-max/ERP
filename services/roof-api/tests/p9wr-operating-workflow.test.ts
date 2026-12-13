import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WR Target history \u00b7 Time to accept a job closeout packet", async () => {
  await checkTargetHistory("closeout-in-review-to-accepted", "in_review", "accepted");
});
