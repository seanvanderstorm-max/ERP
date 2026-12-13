import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMA Weekly record summary \u00b7 Closeouts awaiting independent review", async () => {
  await checkWeeklyRecordSummary("closeout-in-review-open", "in_review", null);
});
