import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALY Weekly record summary \u00b7 Closeout packets returned for missing support", async () => {
  await checkWeeklyRecordSummary("closeout-in-review-to-draft", "in_review", "draft");
});
