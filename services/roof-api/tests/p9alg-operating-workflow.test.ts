import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALG Weekly record summary \u00b7 Time to approve a crew plan", async () => {
  await checkWeeklyRecordSummary("plan-in-review-to-approved", "in_review", "approved");
});
