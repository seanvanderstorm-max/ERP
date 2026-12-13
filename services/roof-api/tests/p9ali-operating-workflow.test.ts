import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALI Weekly record summary \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkWeeklyRecordSummary("plan-in-review-open", "in_review", null);
});
