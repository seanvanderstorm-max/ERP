import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJN Weekly record summary \u00b7 Time to clear a proposal for delivery", async () => {
  await checkWeeklyRecordSummary("proposal-in-review-to-prepared", "in_review", "prepared");
});
