import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RM Time target review \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkTimeTarget("order-in-review-to-prepared", "in_review", "prepared");
});
