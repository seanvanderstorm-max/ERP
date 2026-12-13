import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZV Period record review \u00b7 Time to approve a crew plan", async () => {
  await checkPeriodRecords("plan-in-review-to-approved", "in_review", "approved");
});
