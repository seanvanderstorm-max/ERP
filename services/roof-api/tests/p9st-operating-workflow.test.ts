import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9ST Time target review \u00b7 Punch evidence returned for correction", async () => {
  await checkTimeTarget("punch-in-review-to-draft", "in_review", "draft");
});
