import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PG Weekly comparison \u00b7 Time to verify a job-cost source", async () => {
  await checkOperatingWeeks("source-in-review-to-accepted", "in_review", "accepted");
});
