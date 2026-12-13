import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VE Target history \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkTargetHistory("takeoff-review-ready-open", "review_ready", null);
});
