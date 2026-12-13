import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WY Target history \u00b7 Job-cost sources waiting for verification", async () => {
  await checkTargetHistory("source-in-review-open", "in_review", null);
});
