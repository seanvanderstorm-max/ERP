import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XS Target history \u00b7 Time to accept an accounting handoff", async () => {
  await checkTargetHistory("package-in-review-to-accepted", "in_review", "accepted");
});
