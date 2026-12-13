import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TI Time target review \u00b7 Cost allocations awaiting approval", async () => {
  await checkTimeTarget("allocation-in-review-open", "in_review", null);
});
