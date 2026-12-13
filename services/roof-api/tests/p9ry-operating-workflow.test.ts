import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RY Time target review \u00b7 Material receipts awaiting acceptance", async () => {
  await checkTimeTarget("receipt-in-review-open", "in_review", null);
});
