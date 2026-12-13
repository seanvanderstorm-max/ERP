import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9XJ Target history \u00b7 Time to clear a variance explanation", async () => {
  await checkTargetHistory("variance-in-review-to-accepted", "in_review", "accepted");
});
