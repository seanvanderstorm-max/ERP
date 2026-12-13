import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VY Target history \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkTargetHistory("case-in-review-open", "in_review", null);
});
