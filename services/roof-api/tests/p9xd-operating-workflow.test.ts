import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XD Target history \u00b7 Cost allocations awaiting approval", async () => {
  await checkTargetHistory("allocation-in-review-open", "in_review", null);
});
