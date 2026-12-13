import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAE Period record review \u00b7 Time to verify installed progress", async () => {
  await checkPeriodRecords("progress-in-review-to-accepted", "in_review", "accepted");
});
