import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZQ Period record review \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkPeriodRecords("case-in-review-to-accepted", "in_review", "accepted");
});
