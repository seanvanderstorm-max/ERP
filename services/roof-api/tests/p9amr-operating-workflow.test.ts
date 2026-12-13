import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMR Weekly record summary \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkWeeklyRecordSummary("variance-in-review-open", "in_review", null);
});
