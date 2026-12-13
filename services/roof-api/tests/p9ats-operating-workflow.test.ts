import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATS Record week comparison \u00b7 Time to verify a job-cost source", async () => {
  await checkRecordWeeks("source-in-review-to-accepted", "in_review", "accepted");
});
