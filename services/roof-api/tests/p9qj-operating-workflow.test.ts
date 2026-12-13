import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QJ Time target review \u00b7 Estimates waiting for pricing approval", async () => {
  await checkTimeTarget("estimate-in-review-open", "in_review", null);
});
