import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJI Weekly record summary \u00b7 Time to approve a submitted estimate", async () => {
  await checkWeeklyRecordSummary("estimate-in-review-to-approved", "in_review", "approved");
});
