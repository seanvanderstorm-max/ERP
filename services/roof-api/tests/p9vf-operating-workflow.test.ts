import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VF Target history \u00b7 Unrecovered takeoff failures", async () => {
  await checkTargetHistory("takeoff-failed-open", "failed", null);
});
