import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMI Weekly record summary \u00b7 Cost allocations returned for recoding", async () => {
  await checkWeeklyRecordSummary("allocation-in-review-to-draft", "in_review", "draft");
});
