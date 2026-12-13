import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WU Target history \u00b7 Closeouts awaiting independent review", async () => {
  await checkTargetHistory("closeout-in-review-open", "in_review", null);
});
