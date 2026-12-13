import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UK Target history \u00b7 Proposals awaiting a reviewer", async () => {
  await checkTargetHistory("proposal-in-review-open", "in_review", null);
});
