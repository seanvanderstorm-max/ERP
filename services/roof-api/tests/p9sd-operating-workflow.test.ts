import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SD Time target review \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkTimeTarget("case-in-review-open", "in_review", null);
});
