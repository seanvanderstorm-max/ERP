import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UD Target history \u00b7 Estimate reviews returned for changes", async () => {
  await checkTargetHistory("estimate-in-review-to-draft", "in_review", "draft");
});
