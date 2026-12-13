import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VH Target history \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkTargetHistory("order-in-review-to-prepared", "in_review", "prepared");
});
