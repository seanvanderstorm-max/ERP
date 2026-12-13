import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QP Time target review \u00b7 Proposals awaiting a reviewer", async () => {
  await checkTimeTarget("proposal-in-review-open", "in_review", null);
});
