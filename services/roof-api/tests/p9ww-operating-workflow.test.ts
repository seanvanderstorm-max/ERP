import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WW Target history \u00b7 Time to verify a job-cost source", async () => {
  await checkTargetHistory("source-in-review-to-accepted", "in_review", "accepted");
});
