import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMY Weekly record summary \u00b7 Time to accept an accounting handoff", async () => {
  await checkWeeklyRecordSummary("package-in-review-to-accepted", "in_review", "accepted");
});
