import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALB Weekly record summary \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkWeeklyRecordSummary("case-in-review-to-accepted", "in_review", "accepted");
});
