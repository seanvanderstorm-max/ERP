import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMM Weekly record summary \u00b7 Cost changes returned for clarification", async () => {
  await checkWeeklyRecordSummary("change-in-review-to-draft", "in_review", "draft");
});
