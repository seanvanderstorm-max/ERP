import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKK Weekly record summary \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkWeeklyRecordSummary("takeoff-review-ready-open", "review_ready", null);
});
