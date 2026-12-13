import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJJ Weekly record summary \u00b7 Estimate reviews returned for changes", async () => {
  await checkWeeklyRecordSummary("estimate-in-review-to-draft", "in_review", "draft");
});
