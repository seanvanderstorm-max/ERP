import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TA Time target review \u00b7 Time to submit a job-cost source", async () => {
  await checkTimeTarget("source-draft-to-in-review", "draft", "in_review");
});
