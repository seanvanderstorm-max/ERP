import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAM Period record review \u00b7 Time to accept a job closeout packet", async () => {
  await checkPeriodRecords("closeout-in-review-to-accepted", "in_review", "accepted");
});
