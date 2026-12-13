import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALH Weekly record summary \u00b7 Crew plans returned for revision", async () => {
  await checkWeeklyRecordSummary("plan-in-review-to-draft", "in_review", "draft");
});
