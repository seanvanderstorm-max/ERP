import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AML Weekly record summary \u00b7 Time to approve a cost change", async () => {
  await checkWeeklyRecordSummary("change-in-review-to-accepted", "in_review", "accepted");
});
