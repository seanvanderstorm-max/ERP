import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZC Period record review \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkPeriodRecords("order-in-review-to-prepared", "in_review", "prepared");
});
