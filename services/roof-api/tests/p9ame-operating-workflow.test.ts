import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AME Weekly record summary \u00b7 Job-cost sources waiting for verification", async () => {
  await checkWeeklyRecordSummary("source-in-review-open", "in_review", null);
});
