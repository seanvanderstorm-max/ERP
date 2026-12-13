import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJO Weekly record summary \u00b7 Proposals returned for rewriting", async () => {
  await checkWeeklyRecordSummary("proposal-in-review-to-draft", "in_review", "draft");
});
