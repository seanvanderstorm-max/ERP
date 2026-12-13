import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKI Weekly record summary \u00b7 Time to verify extracted quantities", async () => {
  await checkWeeklyRecordSummary("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
