import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMU Weekly record summary \u00b7 Time to approve a supplier invoice match", async () => {
  await checkWeeklyRecordSummary("match-in-review-to-accepted", "in_review", "accepted");
});
