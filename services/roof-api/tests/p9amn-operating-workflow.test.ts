import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMN Weekly record summary \u00b7 Cost changes awaiting review", async () => {
  await checkWeeklyRecordSummary("change-in-review-open", "in_review", null);
});
