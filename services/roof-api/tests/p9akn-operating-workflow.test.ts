import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKN Weekly record summary \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkWeeklyRecordSummary("order-in-review-to-prepared", "in_review", "prepared");
});
