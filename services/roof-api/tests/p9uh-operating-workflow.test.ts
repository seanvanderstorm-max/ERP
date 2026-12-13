import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UH Target history \u00b7 Time to clear a proposal for delivery", async () => {
  await checkTargetHistory("proposal-in-review-to-prepared", "in_review", "prepared");
});
