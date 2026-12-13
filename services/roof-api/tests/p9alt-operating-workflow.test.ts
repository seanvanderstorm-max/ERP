import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALT Weekly record summary \u00b7 Time to accept punch item evidence", async () => {
  await checkWeeklyRecordSummary("punch-in-review-to-accepted", "in_review", "accepted");
});
