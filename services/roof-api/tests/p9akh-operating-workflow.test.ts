import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKH Weekly record summary \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkWeeklyRecordSummary("takeoff-intake-to-review-ready", "intake", "review_ready");
});
