import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TD Time target review \u00b7 Job-cost sources waiting for verification", async () => {
  await checkTimeTarget("source-in-review-open", "in_review", null);
});
