import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKW Weekly record summary \u00b7 Time to verify received materials", async () => {
  await checkWeeklyRecordSummary("receipt-in-review-to-accepted", "in_review", "accepted");
});
