import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALR Weekly record summary \u00b7 Installed progress awaiting verification", async () => {
  await checkWeeklyRecordSummary("progress-in-review-open", "in_review", null);
});
