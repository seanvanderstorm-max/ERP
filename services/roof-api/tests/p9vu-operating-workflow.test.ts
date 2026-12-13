import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VU Target history \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkTargetHistory("case-draft-to-in-review", "draft", "in_review");
});
