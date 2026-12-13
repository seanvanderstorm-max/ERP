import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZM Period record review \u00b7 Material receipts returned for correction", async () => {
  await checkPeriodRecords("receipt-in-review-to-draft", "in_review", "draft");
});
