import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJK Weekly record summary \u00b7 Estimates waiting for pricing approval", async () => {
  await checkWeeklyRecordSummary("estimate-in-review-open", "in_review", null);
});
