import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAR Period record review \u00b7 Time to verify a job-cost source", async () => {
  await checkPeriodRecords("source-in-review-to-accepted", "in_review", "accepted");
});
