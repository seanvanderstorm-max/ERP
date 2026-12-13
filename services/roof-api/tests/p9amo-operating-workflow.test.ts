import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMO Weekly record summary \u00b7 Time to submit a variance explanation", async () => {
  await checkWeeklyRecordSummary("variance-draft-to-in-review", "draft", "in_review");
});
