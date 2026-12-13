import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TU Time target review \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkTimeTarget("match-in-review-to-draft", "in_review", "draft");
});
