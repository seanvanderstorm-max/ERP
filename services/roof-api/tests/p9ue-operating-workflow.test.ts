import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UE Target history \u00b7 Estimates waiting for pricing approval", async () => {
  await checkTargetHistory("estimate-in-review-open", "in_review", null);
});
