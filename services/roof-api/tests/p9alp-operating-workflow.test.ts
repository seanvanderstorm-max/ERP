import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALP Weekly record summary \u00b7 Time to verify installed progress", async () => {
  await checkWeeklyRecordSummary("progress-in-review-to-accepted", "in_review", "accepted");
});
