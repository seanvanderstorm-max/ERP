import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMB Weekly record summary \u00b7 Time to submit a job-cost source", async () => {
  await checkWeeklyRecordSummary("source-draft-to-in-review", "draft", "in_review");
});
