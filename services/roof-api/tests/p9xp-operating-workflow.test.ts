import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XP Target history \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkTargetHistory("match-in-review-to-draft", "in_review", "draft");
});
