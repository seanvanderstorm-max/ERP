import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMG Weekly record summary \u00b7 Time to submit a job-cost allocation", async () => {
  await checkWeeklyRecordSummary("allocation-draft-to-in-review", "draft", "in_review");
});
