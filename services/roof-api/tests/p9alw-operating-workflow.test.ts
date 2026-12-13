import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALW Weekly record summary \u00b7 Time to assemble a job closeout", async () => {
  await checkWeeklyRecordSummary("closeout-draft-to-in-review", "draft", "in_review");
});
