import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASD Record week comparison \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkRecordWeeks("order-in-review-to-prepared", "in_review", "prepared");
});
