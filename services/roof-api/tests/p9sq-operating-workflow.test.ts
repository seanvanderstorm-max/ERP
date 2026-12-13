import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SQ Time target review \u00b7 Installed progress awaiting verification", async () => {
  await checkTimeTarget("progress-in-review-open", "in_review", null);
});
