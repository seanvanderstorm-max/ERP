import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZL Period record review \u00b7 Time to verify received materials", async () => {
  await checkPeriodRecords("receipt-in-review-to-accepted", "in_review", "accepted");
});
