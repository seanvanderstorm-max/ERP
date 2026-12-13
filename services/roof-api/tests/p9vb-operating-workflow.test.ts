import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VB Target history \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkTargetHistory("takeoff-intake-to-review-ready", "intake", "review_ready");
});
