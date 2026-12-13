import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XC Target history \u00b7 Cost allocations returned for recoding", async () => {
  await checkTargetHistory("allocation-in-review-to-draft", "in_review", "draft");
});
