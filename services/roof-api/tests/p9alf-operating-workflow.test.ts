import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALF Weekly record summary \u00b7 Time to submit a crew plan", async () => {
  await checkWeeklyRecordSummary("plan-draft-to-in-review", "draft", "in_review");
});
