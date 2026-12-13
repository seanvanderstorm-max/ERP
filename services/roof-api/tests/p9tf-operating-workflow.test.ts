import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TF Time target review \u00b7 Time to submit a job-cost allocation", async () => {
  await checkTimeTarget("allocation-draft-to-in-review", "draft", "in_review");
});
