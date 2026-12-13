import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMV Weekly record summary \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkWeeklyRecordSummary("match-in-review-to-draft", "in_review", "draft");
});
