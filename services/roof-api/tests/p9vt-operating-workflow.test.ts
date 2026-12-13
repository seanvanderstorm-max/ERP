import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VT Target history \u00b7 Material receipts awaiting acceptance", async () => {
  await checkTargetHistory("receipt-in-review-open", "in_review", null);
});
