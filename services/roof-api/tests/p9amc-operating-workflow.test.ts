import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMC Weekly record summary \u00b7 Time to verify a job-cost source", async () => {
  await checkWeeklyRecordSummary("source-in-review-to-accepted", "in_review", "accepted");
});
