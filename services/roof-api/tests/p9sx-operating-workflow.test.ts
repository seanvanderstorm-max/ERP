import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SX Time target review \u00b7 Closeout packets returned for missing support", async () => {
  await checkTimeTarget("closeout-in-review-to-draft", "in_review", "draft");
});
