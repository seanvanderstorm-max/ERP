import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJH Weekly record summary \u00b7 Time to submit an estimate", async () => {
  await checkWeeklyRecordSummary("estimate-draft-to-in-review", "draft", "in_review");
});
