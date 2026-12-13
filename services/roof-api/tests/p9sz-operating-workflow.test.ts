import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SZ Time target review \u00b7 Closeouts awaiting independent review", async () => {
  await checkTimeTarget("closeout-in-review-open", "in_review", null);
});
