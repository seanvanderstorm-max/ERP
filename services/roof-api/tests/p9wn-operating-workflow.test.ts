import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9WN Target history \u00b7 Time to accept punch item evidence", async () => {
  await checkTargetHistory("punch-in-review-to-accepted", "in_review", "accepted");
});
