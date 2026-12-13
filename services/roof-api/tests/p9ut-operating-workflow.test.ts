import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UT Target history \u00b7 Time from proposal view to signature", async () => {
  await checkTargetHistory("delivery-viewed-to-executed", "viewed", "executed");
});
