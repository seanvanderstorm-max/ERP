import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QI Time target review \u00b7 Estimate reviews returned for changes", async () => {
  await checkTimeTarget("estimate-in-review-to-draft", "in_review", "draft");
});
