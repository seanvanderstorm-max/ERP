import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALV Weekly record summary \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkWeeklyRecordSummary("punch-in-review-open", "in_review", null);
});
