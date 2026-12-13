import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UW Target history \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkTargetHistory("delivery-viewed-open", "viewed", null);
});
