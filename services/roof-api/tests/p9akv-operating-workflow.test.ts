import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AKV Weekly record summary \u00b7 Time to submit a material receipt", async () => {
  await checkWeeklyRecordSummary("receipt-draft-to-in-review", "draft", "in_review");
});
