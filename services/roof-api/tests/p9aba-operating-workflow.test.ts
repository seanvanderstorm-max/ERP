import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABA Period record review \u00b7 Time to approve a cost change", async () => {
  await checkPeriodRecords("change-in-review-to-accepted", "in_review", "accepted");
});
