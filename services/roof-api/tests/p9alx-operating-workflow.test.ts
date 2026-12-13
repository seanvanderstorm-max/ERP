import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALX Weekly record summary \u00b7 Time to accept a job closeout packet", async () => {
  await checkWeeklyRecordSummary("closeout-in-review-to-accepted", "in_review", "accepted");
});
