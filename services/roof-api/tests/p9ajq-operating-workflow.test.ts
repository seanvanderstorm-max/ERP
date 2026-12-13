import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJQ Weekly record summary \u00b7 Proposals awaiting a reviewer", async () => {
  await checkWeeklyRecordSummary("proposal-in-review-open", "in_review", null);
});
