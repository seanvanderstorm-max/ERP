import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMJ Weekly record summary \u00b7 Cost allocations awaiting approval", async () => {
  await checkWeeklyRecordSummary("allocation-in-review-open", "in_review", null);
});
