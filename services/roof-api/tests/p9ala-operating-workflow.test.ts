import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALA Weekly record summary \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkWeeklyRecordSummary("case-draft-to-in-review", "draft", "in_review");
});
