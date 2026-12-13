import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TH Time target review \u00b7 Cost allocations returned for recoding", async () => {
  await checkTimeTarget("allocation-in-review-to-draft", "in_review", "draft");
});
