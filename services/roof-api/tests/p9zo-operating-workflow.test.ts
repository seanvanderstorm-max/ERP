import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZO Period record review \u00b7 Material receipts awaiting acceptance", async () => {
  await checkPeriodRecords("receipt-in-review-open", "in_review", null);
});
