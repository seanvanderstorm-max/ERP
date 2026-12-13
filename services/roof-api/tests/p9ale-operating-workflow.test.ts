import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALE Weekly record summary \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkWeeklyRecordSummary("case-in-review-open", "in_review", null);
});
