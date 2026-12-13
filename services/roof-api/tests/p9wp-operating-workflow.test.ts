import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WP Target history \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkTargetHistory("punch-in-review-open", "in_review", null);
});
