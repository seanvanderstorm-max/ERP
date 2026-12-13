import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VD Target history \u00b7 Takeoff processing failures after intake", async () => {
  await checkTargetHistory("takeoff-intake-to-failed", "intake", "failed");
});
