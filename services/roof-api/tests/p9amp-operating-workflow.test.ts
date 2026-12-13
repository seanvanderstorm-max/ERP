import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMP Weekly record summary \u00b7 Time to clear a variance explanation", async () => {
  await checkWeeklyRecordSummary("variance-in-review-to-accepted", "in_review", "accepted");
});
