import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VC Target history \u00b7 Time to verify extracted quantities", async () => {
  await checkTargetHistory("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
