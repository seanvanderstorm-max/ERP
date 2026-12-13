import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TV Time target review \u00b7 Invoice matches awaiting review", async () => {
  await checkTimeTarget("match-in-review-open", "in_review", null);
});
